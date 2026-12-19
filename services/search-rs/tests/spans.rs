//! The server records one `search` span per request, continuing the caller's
//! trace, with a child span per stage, and never records the query text.
#![cfg(feature = "server")]

use opentelemetry::global;
use opentelemetry::trace::{SpanId, TraceId};
use opentelemetry_sdk::trace::{InMemorySpanExporter, SdkTracerProvider};
use pokedex_search_rs::{corpus, search::Searcher, server::traced_search};
use std::path::Path;

#[test]
fn one_trace_per_request_with_a_span_per_stage() {
    let exporter = InMemorySpanExporter::default();
    let provider = SdkTracerProvider::builder()
        .with_simple_exporter(exporter.clone())
        .build();
    global::set_tracer_provider(provider.clone());
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../search");
    let searcher = Searcher::new(corpus::load(&root.join("data/creatures.json")).unwrap());

    let trace = "4bf92f3577b34da6a3ce929d0e0e4736";
    let caller = "00f067aa0ba902b7";
    let query = "a ghost that strikes from the shadows";
    let out = traced_search(
        &searcher,
        query,
        10,
        Some(&format!("00-{trace}-{caller}-01")),
    );
    assert_eq!(out["trace_id"], trace);

    let spans = exporter.get_finished_spans().unwrap();
    let mut names: Vec<&str> = spans.iter().map(|s| s.name.as_ref()).collect();
    names.sort();
    assert_eq!(
        names,
        [
            "search",
            "search.filter",
            "search.fuse",
            "search.lexical",
            "search.parse",
            "search.vector"
        ]
    );
    let server = spans.iter().find(|s| s.name == "search").unwrap();
    assert_eq!(server.parent_span_id, SpanId::from_hex(caller).unwrap());
    for s in &spans {
        assert_eq!(s.span_context.trace_id(), TraceId::from_hex(trace).unwrap());
        if s.name != "search" {
            assert_eq!(
                s.parent_span_id,
                server.span_context.span_id(),
                "{} parent",
                s.name
            );
        }
        for kv in &s.attributes {
            assert!(
                !kv.value.as_str().contains("ghost"),
                "{} records query text",
                s.name
            );
        }
    }
    let attr = |k: &str| {
        server
            .attributes
            .iter()
            .find(|kv| kv.key.as_str() == k)
            .map(|kv| kv.value.to_string())
    };
    assert_eq!(attr("search.query_length"), Some(query.len().to_string()));
    assert_eq!(
        attr("search.hits"),
        Some(out["hits"].as_array().unwrap().len().to_string())
    );

    // An invalid traceparent starts a new trace instead of continuing a bogus one.
    exporter.reset();
    let out = traced_search(&searcher, query, 10, Some("00-not-a-trace-01"));
    let id = out["trace_id"].as_str().unwrap();
    assert_eq!(id.len(), 32);
    assert_ne!(id, trace);
    let spans = exporter.get_finished_spans().unwrap();
    let server = spans.iter().find(|s| s.name == "search").unwrap();
    assert_eq!(server.span_context.trace_id().to_string(), id);
    assert_eq!(server.parent_span_id, SpanId::INVALID);
    let _ = provider.shutdown();
}
