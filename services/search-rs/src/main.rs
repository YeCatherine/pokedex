//! HTTP API matching the Python service: POST /search {q, k}, GET /health.
//!
//!   cargo run --release            # PORT (default 5340), CORPUS_PATH
//!   OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 cargo run --release   # also export spans

use pokedex_search_rs::{corpus, search::Searcher, server};

#[tokio::main]
async fn main() {
    let catalogue =
        corpus::load(&corpus::default_path()).unwrap_or_else(|e| panic!("catalogue: {e}"));
    let tracing = server::init_tracing();
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(5340);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .expect("bind");
    println!(
        "pokedex-search-rs on http://127.0.0.1:{port} (spans {})",
        if tracing.is_some() {
            "exported over OTLP"
        } else {
            "not exported"
        }
    );
    axum::serve(listener, server::app(Searcher::new(catalogue)))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("serve");
    if let Some(provider) = tracing {
        let _ = provider.shutdown();
    }
}
