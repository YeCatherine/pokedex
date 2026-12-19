//! HTTP API matching the Python service: POST /search {q, k}, GET /health.
//!
//!   cargo run --release            # PORT (default 5340), CORPUS_PATH

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use pokedex_search_rs::{corpus, search::Searcher, trace};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

#[derive(Deserialize)]
struct SearchRequest {
    q: String,
    #[serde(default = "default_k")]
    k: usize,
}

fn default_k() -> usize {
    10
}

type Shared = Arc<Searcher>;

async fn health(State(s): State<Shared>) -> Json<Value> {
    Json(json!({"status": "ok", "documents": s.catalogue.len(), "embedder": "hashing-trigram-512"}))
}

async fn search(
    State(s): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<SearchRequest>,
) -> (StatusCode, Json<Value>) {
    let q_len = body.q.chars().count();
    if q_len == 0 || q_len > 200 || !(1..=30).contains(&body.k) {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"detail": "q must be 1-200 characters and k 1-30"})),
        );
    }
    let tp = headers.get("traceparent").and_then(|v| v.to_str().ok());
    let mut out = serde_json::to_value(s.search(&body.q, body.k)).expect("serialisable");
    out["trace_id"] = json!(trace::trace_id(tp));
    (StatusCode::OK, Json(out))
}

#[tokio::main]
async fn main() {
    let catalogue =
        corpus::load(&corpus::default_path()).unwrap_or_else(|e| panic!("catalogue: {e}"));
    let app = Router::new()
        .route("/health", get(health))
        .route("/search", post(search))
        .with_state(Arc::new(Searcher::new(catalogue)));
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(5340);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .expect("bind");
    println!("pokedex-search-rs on http://127.0.0.1:{port}");
    axum::serve(listener, app).await.expect("serve");
}
