//! The local re-ranker against a mock OpenAI-compatible server on 127.0.0.1: a good
//! answer re-orders, and every failure (refused, error status, slow headers, a
//! trickling body, an unusable answer) keeps the retrieval order, adds a note
//! and returns within the deadline.

use pokedex_desktop_lib::{LocalReranker, answer_with, fallback_note, is_loopback};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const DESCRIBE: &str = "an attack that leaves the target burned";
const TIMEOUT: Duration = Duration::from_millis(400);

type Behaviour = fn(&mut TcpStream, &Value);

struct Mock {
    url: String,
    bodies: Arc<Mutex<Vec<Value>>>,
}

/// Serves each connection on its own thread: reads one request, records its body, then behaves.
fn serve(behaviour: Behaviour) -> Mock {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());
    let bodies = Arc::new(Mutex::new(Vec::new()));
    let seen = bodies.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { return };
            let seen = seen.clone();
            std::thread::spawn(move || {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                assert!(first.starts_with("POST /v1/chat/completions "), "{first}");
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = v.trim().parse().unwrap();
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let body: Value = serde_json::from_slice(&body).unwrap();
                seen.lock().unwrap().push(body.clone());
                behaviour(&mut stream, &body);
            });
        }
    });
    Mock { url, bodies }
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
}

/// The candidate names the request offered, in retrieval order.
fn offered(body: &Value) -> Vec<String> {
    body["response_format"]["json_schema"]["schema"]["properties"]["ranking"]["items"]["enum"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n.as_str().unwrap().to_string())
        .collect()
}

fn reversed_answer(stream: &mut TcpStream, body: &Value) {
    let mut names = offered(body);
    names.reverse();
    let content = json!({ "ranking": names }).to_string();
    let answer = json!({
        "model": "qwen3:1.7b",
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 412, "completion_tokens": 37}
    });
    respond(stream, "200 OK", &answer.to_string());
}

fn reranker(url: &str) -> LocalReranker {
    LocalReranker::new("ollama", "qwen3:1.7b", url, TIMEOUT).unwrap()
}

fn names(out: &Value) -> Vec<String> {
    out["hits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| h["name"].as_str().unwrap().to_string())
        .collect()
}

fn retrieval_order() -> Vec<String> {
    names(&answer_with(DESCRIBE, 8, None).unwrap())
}

#[test]
fn a_local_model_reorders_describe_questions() {
    let mock = serve(reversed_answer);
    let out = answer_with(DESCRIBE, 8, Some(&reranker(&mock.url))).unwrap();
    let mut expected = retrieval_order();
    assert!(expected.len() > 1);
    expected.reverse();
    assert_eq!(names(&out), expected);
    assert_eq!(out["route"], "describe");
    assert_eq!(out["llm"]["error"], Value::Null);
    assert_eq!(
        (
            out["llm"]["input_tokens"].as_u64(),
            out["llm"]["output_tokens"].as_u64()
        ),
        (Some(412), Some(37))
    );
    let why = out["hits"][0]["why"].as_array().unwrap();
    assert!(
        why.contains(&json!("ranked first by qwen3:1.7b")),
        "{why:?}"
    );
    assert!(
        !why.iter()
            .any(|w| w.as_str().unwrap().starts_with("retrieval order"))
    );

    let bodies = mock.bodies.lock().unwrap();
    assert_eq!(bodies.len(), 1);
    assert_eq!(bodies[0]["model"], "qwen3:1.7b");
    assert_eq!(bodies[0]["reasoning_effort"], "none");
    assert_eq!(offered(&bodies[0]), retrieval_order());
}

#[test]
fn other_questions_never_reach_the_model() {
    let mock = serve(reversed_answer);
    let local = reranker(&mock.url);
    for q in [
        "ripplet",
        "fast water creatures",
        "what does fernlynx evolve into",
        "slowest creature",
    ] {
        let out = answer_with(q, 8, Some(&local)).unwrap();
        assert_eq!(out["llm"], Value::Null, "{q}");
        assert!(
            out["hits"][0]["why"]
                .as_array()
                .unwrap()
                .iter()
                .all(|w| !w.as_str().unwrap().starts_with("retrieval order"))
        );
    }
    assert!(mock.bodies.lock().unwrap().is_empty());
}

/// Runs a describe question against a reranker at `url`, checks the fallback and the time it took.
fn falls_back(url: &str, kind: &str) {
    let start = Instant::now();
    let out = answer_with(DESCRIBE, 8, Some(&reranker(url))).unwrap();
    let took = start.elapsed();
    assert_eq!(names(&out), retrieval_order(), "{kind}");
    assert_eq!(out["llm"]["error"], kind);
    assert_eq!(out["llm"]["provider"], "ollama");
    let why = out["hits"][0]["why"].as_array().unwrap();
    assert!(why.contains(&json!(fallback_note(kind))), "{why:?}");
    assert!(
        took < TIMEOUT + Duration::from_millis(600),
        "{kind} took {took:?}"
    );
}

#[test]
fn nothing_listening_keeps_the_retrieval_order() {
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    falls_back(&format!("http://127.0.0.1:{port}/v1"), "unavailable");
}

#[test]
fn an_error_status_keeps_the_retrieval_order() {
    let mock = serve(|s, _| {
        respond(
            s,
            "404 Not Found",
            r#"{"error":"model 'qwen3:1.7b' not found"}"#,
        )
    });
    falls_back(&mock.url, "unavailable");
}

#[test]
fn a_dropped_connection_keeps_the_retrieval_order() {
    let mock = serve(|s, _| {
        let _ = s.shutdown(std::net::Shutdown::Both);
    });
    falls_back(&mock.url, "unavailable");
}

#[test]
fn slow_headers_time_out() {
    let mock = serve(|s, b| {
        std::thread::sleep(Duration::from_secs(3));
        reversed_answer(s, b);
    });
    falls_back(&mock.url, "timeout");
}

#[test]
fn a_trickling_body_times_out_at_the_deadline() {
    let mock = serve(|s, _| {
        let _ = s.write_all(
            b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 4000\r\n\r\n{",
        );
        for _ in 0..40 {
            std::thread::sleep(Duration::from_millis(100));
            if s.write_all(b" ").is_err() {
                return;
            }
        }
    });
    falls_back(&mock.url, "timeout");
}

#[test]
fn unusable_answers_keep_the_retrieval_order() {
    let not_json = serve(|s, _| respond(s, "200 OK", "<html>proxy</html>"));
    falls_back(&not_json.url, "malformed");
    let chatty = serve(|s, _| {
        let answer = json!({"choices": [{"message": {"content": "Sure! Shadewisp is best."}}]});
        respond(s, "200 OK", &answer.to_string());
    });
    falls_back(&chatty.url, "malformed");
    let empty = serve(|s, _| respond(s, "200 OK", r#"{"choices": []}"#));
    falls_back(&empty.url, "malformed");
}

#[test]
fn off_says_so_and_asks_nobody() {
    let out = answer_with(DESCRIBE, 8, None).unwrap();
    assert_eq!(out["llm"]["error"], "off");
    let why = out["hits"][0]["why"].as_array().unwrap();
    assert!(
        why.contains(&json!("retrieval order: local re-ranking is off")),
        "{why:?}"
    );
}

#[test]
fn only_models_on_this_machine_are_allowed() {
    for ok in [
        "http://127.0.0.1:11434/v1",
        "http://localhost:5320/v1",
        "http://[::1]:8000/v1",
        "http://127.1.2.3/v1",
    ] {
        assert!(is_loopback(ok), "{ok}");
    }
    for no in [
        "https://127.0.0.1/v1",
        "http://example.com/v1",
        "http://10.0.0.2:11434/v1",
        "http://127.0.0.1.example.com/v1",
        "http://localhost@example.com/v1",
        "http://[::1].example.com/v1",
        "127.0.0.1:11434",
    ] {
        assert!(!is_loopback(no), "{no}");
        assert!(
            LocalReranker::new("ollama", "m", no, TIMEOUT).is_err(),
            "{no}"
        );
    }
}

#[test]
fn settings_come_from_the_environment() {
    let env = |pairs: &[(&str, &str)]| {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |key: &str| map.get(key).cloned()
    };
    let default = LocalReranker::from_env(env(&[])).unwrap().unwrap();
    assert_eq!(
        (pokedex_search_rs::rerank::Reranker::model(&default)),
        "qwen3:1.7b"
    );
    assert!(
        LocalReranker::from_env(env(&[("POKEDEX_RERANKER", "off")]))
            .unwrap()
            .is_none()
    );
    assert!(
        LocalReranker::from_env(env(&[("POKEDEX_RERANKER", "llamacpp:phi")]))
            .unwrap()
            .is_some()
    );
    for bad in [
        vec![("POKEDEX_RERANKER", "anthropic:claude-opus-5-5")],
        vec![("POKEDEX_RERANKER", "ollama")],
        vec![("OLLAMA_URL", "http://192.168.1.5:11434/v1")],
        vec![("POKEDEX_RERANK_TIMEOUT_MS", "0")],
        vec![("POKEDEX_RERANK_TIMEOUT_MS", "soon")],
    ] {
        assert!(LocalReranker::from_env(env(&bad)).is_err(), "{bad:?}");
    }
}

/// The real thing, when Ollama runs here with the model pulled:
/// `cargo test --test local_rerank -- --ignored --nocapture`.
#[test]
#[ignore = "needs Ollama on 127.0.0.1:11434 with qwen3:1.7b"]
fn real_local_ollama() {
    let local = LocalReranker::new(
        "ollama",
        "qwen3:1.7b",
        "http://127.0.0.1:11434/v1",
        Duration::from_secs(60),
    )
    .unwrap();
    let start = Instant::now();
    let out = answer_with(DESCRIBE, 8, Some(&local)).unwrap();
    println!(
        "took {:?}\nretrieval {:?}\nanswer    {:?}\nllm {}",
        start.elapsed(),
        retrieval_order(),
        names(&out),
        out["llm"]
    );
    assert_eq!(out["llm"]["error"], Value::Null, "{}", out["llm"]);
    let mut got = names(&out);
    let mut want = retrieval_order();
    got.sort();
    want.sort();
    assert_eq!(got, want, "the model may only reorder the candidates");
}
