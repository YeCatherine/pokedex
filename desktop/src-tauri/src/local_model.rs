//! Re-ranking through a language model on this machine (Ollama, llama.cpp or vLLM,
//! all OpenAI-compatible), with the request the Python gateway sends.
//!
//! Only loopback URLs are accepted, the client has no TLS, ignores proxy
//! variables and follows no redirects, so nothing leaves the machine. Every
//! call has one deadline for connect, send and the whole answer body; a
//! timeout, a refused connection, an error status or an unusable answer
//! becomes a [`RerankError`], and the search keeps its retrieval order.

use pokedex_search_rs::rerank::{
    Candidate, RerankError, RerankResult, Reranker, chat_body, keep_known, read_answer,
};
use serde_json::Value;
use std::time::{Duration, Instant};

/// The local model asked when nothing says otherwise (the one the evals use).
pub const DEFAULT_SPEC: &str = "ollama:qwen3:1.7b";
/// Long enough for a small model to order 8 candidates on a laptop, short enough to wait for.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(8);

/// Provider -> (URL variable, default URL), as in the Python gateway's providers.py.
const PROVIDERS: [(&str, &str, &str); 3] = [
    ("ollama", "OLLAMA_URL", "http://127.0.0.1:11434/v1"),
    ("llamacpp", "LLAMACPP_URL", "http://127.0.0.1:5320/v1"),
    ("vllm", "VLLM_URL", "http://127.0.0.1:8000/v1"),
];

pub struct LocalReranker {
    provider: String,
    model: String,
    base_url: String,
    timeout: Duration,
    agent: ureq::Agent,
}

/// True for `http://` URLs whose host is localhost, 127.x.x.x or [::1].
pub fn is_loopback(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return false;
    }
    let host = if let Some(v6) = authority.strip_prefix('[') {
        match v6.split_once(']') {
            Some((host, tail)) if tail.is_empty() || tail.starts_with(':') => host,
            _ => return false,
        }
    } else {
        authority.split(':').next().unwrap_or("")
    };
    match host.parse::<std::net::IpAddr>() {
        Ok(ip) => ip.is_loopback(),
        Err(_) => host.eq_ignore_ascii_case("localhost"),
    }
}

impl LocalReranker {
    pub fn new(
        provider: &str,
        model: &str,
        base_url: &str,
        timeout: Duration,
    ) -> Result<Self, String> {
        if !is_loopback(base_url) {
            return Err(format!(
                "{base_url}: the desktop app only asks a model on this machine (http://127.0.0.1, localhost or [::1])"
            ));
        }
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(timeout))
            .http_status_as_error(false)
            .max_redirects(0)
            .proxy(None)
            .build()
            .into();
        Ok(Self {
            provider: provider.to_string(),
            model: model.to_string(),
            base_url: base_url.trim_end_matches('/').to_string(),
            timeout,
            agent,
        })
    }

    /// From `POKEDEX_RERANKER` (`<provider>:<model>`, default [`DEFAULT_SPEC`]; `off` for
    /// none), the provider's URL variable and `POKEDEX_RERANK_TIMEOUT_MS`.
    /// `Ok(None)` means re-ranking is off; `Err` a setting the app refuses.
    pub fn from_env(env: impl Fn(&str) -> Option<String>) -> Result<Option<Self>, String> {
        let spec = env("POKEDEX_RERANKER").unwrap_or_else(|| DEFAULT_SPEC.to_string());
        let spec = spec.trim();
        if spec.is_empty() || spec.eq_ignore_ascii_case("off") {
            return Ok(None);
        }
        let (provider, model) = spec
            .split_once(':')
            .filter(|(_, m)| !m.is_empty())
            .ok_or_else(|| format!("POKEDEX_RERANKER={spec:?}: expected <provider>:<model>"))?;
        let (_, var, default) = PROVIDERS
            .iter()
            .find(|(p, _, _)| *p == provider)
            .ok_or_else(|| format!("{provider:?}: expected ollama, llamacpp or vllm"))?;
        let url = env(var).filter(|u| !u.trim().is_empty());
        let timeout = match env("POKEDEX_RERANK_TIMEOUT_MS") {
            None => DEFAULT_TIMEOUT,
            Some(ms) => match ms.trim().parse::<u64>() {
                Ok(ms) if (1..=60_000).contains(&ms) => Duration::from_millis(ms),
                _ => {
                    return Err(format!(
                        "POKEDEX_RERANK_TIMEOUT_MS={ms:?}: expected 1-60000"
                    ));
                }
            },
        };
        Self::new(provider, model, url.as_deref().unwrap_or(default), timeout).map(Some)
    }

    fn post(&self, body: &Value) -> Result<Value, RerankError> {
        let url = format!("{}/chat/completions", self.base_url);
        let start = Instant::now();
        let response = self
            .agent
            .post(&url)
            .header("content-type", "application/json")
            .send(body.to_string());
        let mut response = response.map_err(|e| failure(&url, e))?;
        let status = response.status().as_u16();
        let text = response
            .body_mut()
            .with_config()
            .limit(1 << 20)
            .read_to_string()
            .map_err(|e| failure(&url, e))?;
        // ureq checks its deadline on network I/O; this also catches a body that ended just past it.
        if start.elapsed() > self.timeout {
            return Err(RerankError::new(
                "timeout",
                format!("{url} ran past its deadline"),
            ));
        }
        if status != 200 {
            let head: String = text.chars().take(200).collect();
            return Err(RerankError::new(
                "unavailable",
                format!("{url} answered {status}: {head}"),
            ));
        }
        serde_json::from_str(&text)
            .map_err(|_| RerankError::new("malformed", format!("{url} sent invalid JSON")))
    }
}

fn failure(url: &str, e: ureq::Error) -> RerankError {
    let timed_out = matches!(e, ureq::Error::Timeout(_))
        || matches!(&e, ureq::Error::Io(io) if matches!(io.kind(), std::io::ErrorKind::TimedOut | std::io::ErrorKind::WouldBlock));
    let kind = if timed_out { "timeout" } else { "unavailable" };
    RerankError::new(kind, format!("{url}: {e}"))
}

impl Reranker for LocalReranker {
    fn provider(&self) -> &str {
        &self.provider
    }

    fn model(&self) -> &str {
        &self.model
    }

    fn rerank(
        &self,
        question: &str,
        candidates: &[Candidate],
    ) -> Result<RerankResult, RerankError> {
        let names: Vec<&str> = candidates.iter().map(|c| c.name.as_str()).collect();
        let start = Instant::now();
        let data = self.post(&chat_body(
            &self.provider,
            &self.model,
            question,
            candidates,
        ))?;
        let latency = start.elapsed().as_secs_f64() * 1000.0;
        let (content, input_tokens, output_tokens) = read_answer(&data)?;
        Ok(RerankResult {
            order: keep_known(content, &names)?,
            model: data["model"].as_str().unwrap_or(&self.model).to_string(),
            input_tokens,
            output_tokens,
            cost_usd: Some(0.0),
            latency_ms: (latency * 100.0).round() / 100.0,
        })
    }
}

/// Stands in when re-ranking is off, so the search decides as usual and reports `off`.
pub struct Off;

impl Reranker for Off {
    fn provider(&self) -> &str {
        "local"
    }

    fn model(&self) -> &str {
        "none"
    }

    fn rerank(&self, _: &str, _: &[Candidate]) -> Result<RerankResult, RerankError> {
        Err(RerankError::new("off", "local re-ranking is off"))
    }
}

/// What the Ask page shows on the first match when a question was worth a model
/// call but the order is still the retrieval one.
pub fn fallback_note(error: &str) -> String {
    let why = match error {
        "off" => "local re-ranking is off",
        "timeout" => "the local model took too long",
        "malformed" => "the local model's answer was unusable",
        _ => "no local model answered",
    };
    format!("retrieval order: {why}")
}
