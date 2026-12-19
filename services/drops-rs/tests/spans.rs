//! Each request is one server span (`drops` or `catch`) continuing the
//! caller's trace, with a child span per stage, and no span carries the
//! caller's coordinates: only the resolution-7 area (about 5 km²).
#![cfg(feature = "server")]

use opentelemetry::KeyValue;
use opentelemetry::global;
use opentelemetry::trace::{SpanId, TraceId};
use opentelemetry_sdk::trace::{InMemorySpanExporter, SdkTracerProvider};
use pokedex_drops_rs::otel::RequestSpan;
use pokedex_drops_rs::spawn::log_cell;

#[test]
fn spans_follow_the_caller_and_never_hold_coordinates() {
    let exporter = InMemorySpanExporter::default();
    let provider = SdkTracerProvider::builder()
        .with_simple_exporter(exporter.clone())
        .build();
    global::set_tracer_provider(provider.clone());

    let trace = "4bf92f3577b34da6a3ce929d0e0e4736";
    let caller = "00f067aa0ba902b7";
    let (lat, lng) = (52.520008, 13.404954);
    let span = RequestSpan::start("catch", Some(&format!("00-{trace}-{caller}-01")));
    let n = span.stage("catch.rules", || 2 + 2);
    assert_eq!(n, 4);
    span.stage("catch.store", || ());
    let id = span.finish(lat, lng, "too-fast", &[KeyValue::new("drops.count", 9_i64)]);
    assert_eq!(id, trace);

    let spans = exporter.get_finished_spans().unwrap();
    let mut names: Vec<&str> = spans.iter().map(|s| s.name.as_ref()).collect();
    names.sort();
    assert_eq!(names, ["catch", "catch.rules", "catch.store"]);
    let server = spans.iter().find(|s| s.name == "catch").unwrap();
    assert_eq!(server.parent_span_id, SpanId::from_hex(caller).unwrap());
    for s in &spans {
        assert_eq!(s.span_context.trace_id(), TraceId::from_hex(trace).unwrap());
        if s.name != "catch" {
            assert_eq!(
                s.parent_span_id,
                server.span_context.span_id(),
                "{} parent",
                s.name
            );
        }
        for kv in &s.attributes {
            let v = kv.value.to_string();
            assert!(
                !v.contains("52.52") && !v.contains("13.40"),
                "{} records a coordinate in {}",
                s.name,
                kv.key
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
    assert_eq!(
        attr("drops.area_res7"),
        log_cell(lat, lng).map(|c| c.to_string())
    );
    assert_eq!(attr("drops.outcome"), Some("too-fast".into()));
    assert_eq!(attr("drops.count"), Some("9".into()));

    // An invalid traceparent starts a new trace.
    exporter.reset();
    let id = RequestSpan::start("drops", Some("00-not-a-trace-01")).finish(lat, lng, "ok", &[]);
    assert_eq!(id.len(), 32);
    assert_ne!(id, trace);
    let spans = exporter.get_finished_spans().unwrap();
    assert_eq!(spans.len(), 1);
    assert_eq!(spans[0].span_context.trace_id().to_string(), id);
    assert_eq!(spans[0].parent_span_id, SpanId::INVALID);
    let _ = provider.shutdown();
}
