//! The routed search sends a local model the request the Python gateway sends
//! (evals/golden/rerank.json), for exactly the questions Python would send, and
//! behaves like Python's Searcher with a router and a re-ranker.

use pokedex_search_rs::decision::DecisionModel;
use pokedex_search_rs::rerank::{Candidate, RerankError, RerankResult, Reranker, chat_body};
use pokedex_search_rs::search::{RERANK_TOP, Searcher};
use pokedex_search_rs::{corpus, decision};
use serde_json::Value;
use std::path::Path;
use std::sync::Mutex;

fn setup() -> (Searcher, DecisionModel) {
    let searcher = Searcher::new(corpus::load(&corpus::default_path()).unwrap());
    (
        searcher,
        DecisionModel::load(&decision::default_path()).unwrap(),
    )
}

/// Records each request body it would send, and answers with the candidates reversed.
struct Reverse {
    fail: Option<&'static str>,
    bodies: Mutex<Vec<(String, Value)>>,
}

impl Reverse {
    fn new(fail: Option<&'static str>) -> Self {
        Self {
            fail,
            bodies: Mutex::new(Vec::new()),
        }
    }
}

impl Reranker for Reverse {
    fn provider(&self) -> &str {
        "ollama"
    }
    fn model(&self) -> &str {
        "qwen3:1.7b"
    }
    fn rerank(&self, q: &str, candidates: &[Candidate]) -> Result<RerankResult, RerankError> {
        let body = chat_body(self.provider(), self.model(), q, candidates);
        self.bodies.lock().unwrap().push((q.to_string(), body));
        if let Some(kind) = self.fail {
            return Err(RerankError::new(kind, "down"));
        }
        Ok(RerankResult {
            order: candidates.iter().rev().map(|c| c.name.clone()).collect(),
            model: "qwen3:1.7b".into(),
            input_tokens: 500,
            output_tokens: 20,
            cost_usd: Some(0.0),
            latency_ms: 3.0,
        })
    }
}

#[test]
fn sends_pythons_request_for_exactly_the_questions_python_routes() {
    let (searcher, router) = setup();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../search/evals");
    let golden: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(root.join("golden/rerank.json")).unwrap())
            .unwrap();
    let questions: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(root.join("golden/top10.json")).unwrap())
            .unwrap();
    let reranker = Reverse::new(None);
    for case in &questions {
        searcher.search_routed(case["q"].as_str().unwrap(), 10, &router, Some(&reranker));
    }
    let sent = reranker.bodies.into_inner().unwrap();
    let want: Vec<(String, Value)> = golden
        .iter()
        .map(|g| (g["q"].as_str().unwrap().to_string(), g["body"].clone()))
        .collect();
    assert_eq!(
        sent.iter().map(|(q, _)| q).collect::<Vec<_>>(),
        want.iter().map(|(q, _)| q).collect::<Vec<_>>()
    );
    for ((q, body), (_, expected)) in sent.iter().zip(&want) {
        assert_eq!(body, expected, "{q}");
    }
    assert_eq!(sent.len(), 14);
}

#[test]
fn reorders_only_describe_questions_and_says_who_ranked_first() {
    let (searcher, router) = setup();
    let q = "an attack that leaves the target burned";
    let before: Vec<String> = searcher
        .search(q, RERANK_TOP)
        .hits
        .into_iter()
        .map(|h| h.name)
        .collect();
    let reranker = Reverse::new(None);
    let result = searcher.search_routed(q, RERANK_TOP, &router, Some(&reranker));
    let after: Vec<String> = result.hits.iter().map(|h| h.name.clone()).collect();
    assert_eq!(after, before.iter().rev().cloned().collect::<Vec<_>>());
    assert_eq!(result.route.as_deref(), Some("describe"));
    let llm = serde_json::to_value(result.llm.as_ref().unwrap()).unwrap();
    assert_eq!(
        llm,
        serde_json::json!({"provider": "ollama", "model": "qwen3:1.7b", "input_tokens": 500,
            "output_tokens": 20, "cost_usd": 0.0, "latency_ms": 3.0, "error": null})
    );
    assert!(
        result.hits[0]
            .why
            .contains(&"ranked first by qwen3:1.7b".to_string())
    );
    assert!(result.timings_ms.contains_key("decide") && result.timings_ms.contains_key("rerank"));

    for other in [
        "ripplet",
        "fast water creatures",
        "what does fernlynx evolve into",
    ] {
        let r = searcher.search_routed(other, 5, &router, Some(&reranker));
        assert!(
            r.llm.is_none() && r.route.as_deref() != Some("describe"),
            "{other}"
        );
    }
    assert_eq!(reranker.bodies.lock().unwrap().len(), 1);
}

#[test]
fn a_failing_reranker_keeps_the_retrieval_order() {
    let (searcher, router) = setup();
    let q = "an attack that leaves the target burned";
    let expected: Vec<String> = searcher
        .search(q, RERANK_TOP)
        .hits
        .into_iter()
        .map(|h| h.name)
        .collect();
    for kind in ["timeout", "unavailable", "malformed"] {
        let result =
            searcher.search_routed(q, RERANK_TOP, &router, Some(&Reverse::new(Some(kind))));
        let names: Vec<String> = result.hits.iter().map(|h| h.name.clone()).collect();
        assert_eq!(names, expected);
        assert_eq!(result.llm.unwrap().error.as_deref(), Some(kind));
        assert!(
            !result.hits[0]
                .why
                .iter()
                .any(|w| w.starts_with("ranked first"))
        );
    }
    // Without a re-ranker the route is still decided and nothing is called.
    let plain = searcher.search_routed(q, RERANK_TOP, &router, None);
    assert_eq!(plain.route.as_deref(), Some("describe"));
    assert!(plain.llm.is_none());
}
