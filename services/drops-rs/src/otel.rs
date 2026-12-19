//! OpenTelemetry spans for the HTTP service.
//!
//! Each request is one server span (`drops` or `catch`) that continues the
//! caller's W3C `traceparent` when it is valid, with a child span per stage.
//! Privacy: a span never holds the caller's coordinates, only the
//! resolution-7 H3 cell (about 5 km²) that the log line also uses. Spans are
//! exported over OTLP/HTTP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set;
//! otherwise they are created and dropped and the trace id still flows.

use crate::spawn::log_cell;
use crate::trace;
use opentelemetry::propagation::TextMapPropagator;
use opentelemetry::trace::{SpanKind, TraceContextExt, Tracer};
use opentelemetry::{Context, KeyValue, global};
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::SdkTracerProvider;
use std::collections::HashMap;

const TRACER: &str = "pokedex-drops-rs";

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
                .with_service_name(TRACER)
                .build(),
        )
        .build();
    global::set_tracer_provider(provider.clone());
    Some(provider)
}

/// The server span of one request.
pub struct RequestSpan {
    cx: Context,
    fallback_id: String,
}

impl RequestSpan {
    /// Starts the `route` span as a child of the caller's span, or as a new
    /// trace when `traceparent` is missing or invalid.
    pub fn start(route: &'static str, traceparent: Option<&str>) -> Self {
        let tracer = global::tracer(TRACER);
        let mut carrier = HashMap::new();
        if let Some(tp) = traceparent {
            carrier.insert("traceparent".to_string(), tp.to_string());
        }
        let parent = TraceContextPropagator::new().extract(&carrier);
        let span = tracer
            .span_builder(route)
            .with_kind(SpanKind::Server)
            .start_with_context(&tracer, &parent);
        Self {
            cx: parent.with_span(span),
            fallback_id: trace::trace_id(traceparent),
        }
    }

    /// Runs one stage of the request inside a child span named `name`.
    pub fn stage<T>(&self, name: &'static str, f: impl FnOnce() -> T) -> T {
        let tracer = global::tracer(TRACER);
        let span = tracer.start_with_context(name, &self.cx);
        let cx = self.cx.with_span(span);
        let out = {
            let _active = cx.clone().attach();
            f()
        };
        cx.span().end();
        out
    }

    /// Ends the span with the request's area (never its coordinates), outcome
    /// and any extra attributes; returns the trace id for the response.
    pub fn finish(self, lat: f64, lng: f64, outcome: &str, extra: &[KeyValue]) -> String {
        let span = self.cx.span();
        let area = log_cell(lat, lng)
            .map(|c| c.to_string())
            .unwrap_or_else(|| "invalid".into());
        span.set_attribute(KeyValue::new("drops.area_res7", area));
        span.set_attribute(KeyValue::new("drops.outcome", outcome.to_string()));
        for kv in extra {
            span.set_attribute(kv.clone());
        }
        let sc = span.span_context().clone();
        span.end();
        if sc.is_valid() {
            sc.trace_id().to_string()
        } else {
            // No tracer provider and no valid parent: still return a usable id.
            self.fallback_id
        }
    }
}
