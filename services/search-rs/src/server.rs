//! HTTP API matching the Python service, with OpenTelemetry spans.
//!
//! Each request is one `search` server span, continuing the caller's W3C
//! `traceparent` when it is valid, with one child span per stage
//! (`search.parse`, `search.filter`, `search.lexical`, `search.vector`,
//! `search.fuse`), the same names the Python service uses. Spans are exported
//! over OTLP/HTTP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; otherwise they
//! are created and dropped, and the trace id still flows. The query text is
//! never recorded, only its length.

use crate::search::Searcher;
use crate::trace;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use opentelemetry::propagation::TextMapPropagator;
use opentelemetry::trace::{SpanKind, TraceContextExt, Tracer};
use opentelemetry::{KeyValue, global};
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::SdkTracerProvider;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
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

/// Installs an OTLP/HTTP exporter when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
/// Keep the provider and call `shutdown` on exit so queued spans are sent.
pub fn init_tracing() -> Option<SdkTracerProvider> {
    std::env::var_os("OTEL_EXPORTER_OTLP_ENDPOINT")?;
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .build()
        .map_err(|e| eprintln!("OTLP exporter not started: {e}"))
        .ok()?;
    let provider = SdkTracerProvider::builder()
        .with_batch_exporter(exporter)
        .with_resource(
            opentelemetry_sdk::Resource::builder()
                .with_service_name("pokedex-search-rs")
                .build(),
        )
        .build();
    global::set_tracer_provider(provider.clone());
    Some(provider)
}

/// One search inside a `search` server span; returns the response body with `trace_id`.
pub fn traced_search(s: &Searcher, q: &str, k: usize, traceparent: Option<&str>) -> Value {
    let tracer = global::tracer("pokedex-search-rs");
    let mut carrier = HashMap::new();
    if let Some(tp) = traceparent {
        carrier.insert("traceparent".to_string(), tp.to_string());
    }
    let parent = TraceContextPropagator::new().extract(&carrier);
    let span = tracer
        .span_builder("search")
        .with_kind(SpanKind::Server)
        .start_with_context(&tracer, &parent);
    let cx = parent.with_span(span);
    let result = {
        let _active = cx.clone().attach();
        s.search(q, k)
    };
    let span = cx.span();
    span.set_attribute(KeyValue::new(
        "search.query_length",
        q.chars().count() as i64,
    ));
    span.set_attribute(KeyValue::new("search.hits", result.hits.len() as i64));
    span.set_attribute(KeyValue::new(
        "search.structured",
        result.parsed.structured(),
    ));
    let sc = span.span_context().clone();
    span.end();
    let mut out = serde_json::to_value(result).expect("serialisable");
    out["trace_id"] = json!(if sc.is_valid() {
        sc.trace_id().to_string()
    } else {
        // No tracer provider and no valid parent: still return a usable id.
        trace::trace_id(traceparent)
    });
    out
}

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
    (StatusCode::OK, Json(traced_search(&s, &body.q, body.k, tp)))
}

pub fn app(searcher: Searcher) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/search", post(search))
        .with_state(Arc::new(searcher))
}
