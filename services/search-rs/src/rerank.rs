//! LLM re-ranking contract (port of gateway/rerank.py, without a transport): the
//! prompt, the JSON schema that limits the answer to the candidates' names, the
//! OpenAI-compatible request body and the reading of the answer. Whoever owns
//! the HTTP client (the desktop app, for a model on the same machine)
//! implements [`Reranker`]; `tests/rerank_parity.rs` holds the request body to
//! the one the Python gateway sends.

use serde::Serialize;
use serde_json::{Value, json};

pub const SYSTEM: &str = "You rank creatures from a fictional catalogue by how well each one answers a question. \
Judge only from the descriptions given; do not use outside knowledge. \
Return every candidate name exactly once, best match first.";

#[derive(Debug, Clone, PartialEq)]
pub struct Candidate {
    pub name: String,
    pub text: String,
}

/// Why a re-rank produced no order. `kind` uses the Python gateway's words:
/// `timeout`, `unavailable`, `malformed` (and `refused` for hosted models).
#[derive(Debug, Clone, PartialEq)]
pub struct RerankError {
    pub kind: &'static str,
    pub message: String,
}

impl RerankError {
    pub fn new(kind: &'static str, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

impl std::fmt::Display for RerankError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.kind, self.message)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct RerankResult {
    /// Every candidate name exactly once, best first.
    pub order: Vec<String>,
    /// The model that answered (servers may name it more precisely than the request).
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    /// Zero for a model on this machine; None when the price is unknown.
    pub cost_usd: Option<f64>,
    pub latency_ms: f64,
}

/// The one model call a search may make, as the Python service reports it (`llm`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LlmCall {
    pub provider: String,
    pub model: String,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_usd: Option<f64>,
    pub latency_ms: f64,
    pub error: Option<String>,
}

pub trait Reranker: Send + Sync {
    fn provider(&self) -> &str;
    fn model(&self) -> &str;
    fn rerank(&self, question: &str, candidates: &[Candidate])
    -> Result<RerankResult, RerankError>;
}

pub fn prompt(question: &str, candidates: &[Candidate]) -> String {
    let lines: Vec<String> = candidates
        .iter()
        .enumerate()
        .map(|(i, c)| format!("{}. {}: {}", i + 1, c.name, c.text))
        .collect();
    format!("Question: {question}\n\nCandidates:\n{}", lines.join("\n"))
}

pub fn schema(names: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": {"ranking": {"type": "array", "items": {"type": "string", "enum": names}}},
        "required": ["ranking"],
        "additionalProperties": false,
    })
}

/// The `POST /chat/completions` body, as `rerank.chat_body` builds it in Python.
pub fn chat_body(provider: &str, model: &str, question: &str, candidates: &[Candidate]) -> Value {
    let names: Vec<&str> = candidates.iter().map(|c| c.name.as_str()).collect();
    let mut body = json!({
        "model": model,
        "temperature": 0,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt(question, candidates)},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "ranking", "strict": true, "schema": schema(&names)},
        },
    });
    if provider == "ollama" {
        body["reasoning_effort"] = json!("none"); // thinking models answer directly
    }
    body
}

/// The model's order, limited to known names without repeats; names it left out keep their order.
pub fn keep_known(answer: &str, names: &[&str]) -> Result<Vec<String>, RerankError> {
    let malformed = || {
        RerankError::new(
            "malformed",
            "the model did not answer with the ranking JSON",
        )
    };
    let parsed: Value = serde_json::from_str(answer).map_err(|_| malformed())?;
    let object = parsed.as_object().ok_or_else(malformed)?;
    let ranking = object
        .get("ranking")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut order: Vec<String> = Vec::new();
    for name in ranking.iter().filter_map(Value::as_str) {
        if names.contains(&name) && !order.iter().any(|o| o == name) {
            order.push(name.to_string());
        }
    }
    for name in names {
        if !order.iter().any(|o| o == name) {
            order.push((*name).to_string());
        }
    }
    Ok(order)
}

/// `choices[0].message.content` and the token counts of an OpenAI-compatible answer.
pub fn read_answer(data: &Value) -> Result<(&str, u64, u64), RerankError> {
    let content = data["choices"][0]["message"]["content"]
        .as_str()
        .ok_or_else(|| RerankError::new("malformed", "no message in the answer"))?;
    let usage = &data["usage"];
    let count = |key: &str| usage[key].as_u64().unwrap_or(0);
    Ok((content, count("prompt_tokens"), count("completion_tokens")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NAMES: [&str; 3] = ["ripplet", "shadewisp", "owlumen"];

    #[test]
    fn keeps_only_known_names_once_and_appends_the_ones_left_out() {
        let answer = r#"{"ranking": ["owlumen", "pikachu", "owlumen", "ripplet"]}"#;
        assert_eq!(
            keep_known(answer, &NAMES).unwrap(),
            ["owlumen", "ripplet", "shadewisp"]
        );
        for bad in ["sure! here you go", "[\"owlumen\"]", ""] {
            assert_eq!(keep_known(bad, &NAMES).unwrap_err().kind, "malformed");
        }
        // An object without a ranking list keeps the retrieval order, as in Python.
        assert_eq!(keep_known(r#"{"ranking": 3}"#, &NAMES).unwrap(), NAMES);
    }

    #[test]
    fn asks_for_a_schema_limited_to_the_candidates() {
        let candidates: Vec<Candidate> = NAMES
            .iter()
            .zip(["water", "ghost", "night bird"])
            .map(|(n, t)| Candidate {
                name: n.to_string(),
                text: t.to_string(),
            })
            .collect();
        let body = chat_body("ollama", "qwen3:1.7b", "hides in the dark", &candidates);
        assert_eq!(body["temperature"], 0);
        assert_eq!(body["reasoning_effort"], "none");
        let schema = &body["response_format"]["json_schema"]["schema"];
        assert_eq!(
            schema["properties"]["ranking"]["items"]["enum"],
            json!(NAMES)
        );
        let user = body["messages"][1]["content"].as_str().unwrap();
        assert!(user.contains("3. owlumen: night bird"), "{user}");
        assert!(
            chat_body("llamacpp", "m", "q", &candidates)
                .get("reasoning_effort")
                .is_none()
        );
    }

    #[test]
    fn reads_the_message_and_its_tokens() {
        let data = json!({"choices": [{"message": {"content": "{}"}}],
            "usage": {"prompt_tokens": 84, "completion_tokens": 28}});
        assert_eq!(read_answer(&data).unwrap(), ("{}", 84, 28));
        assert_eq!(
            read_answer(&json!({"choices": []})).unwrap_err().kind,
            "malformed"
        );
    }
}
