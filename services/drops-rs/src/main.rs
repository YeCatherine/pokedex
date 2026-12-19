//! HTTP API: GET /drops?lat&lng, POST /catch, GET /health.
//!
//!   cargo run --release   # PORT (5350), DROPS_SEED, DROPS_DB (drops.sqlite), CATALOGUE_PATH
//!
//! DROPS_FIXED_NOW (unix seconds) pins the clock for end-to-end tests only.
//! OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 also exports spans (see src/otel.rs).

use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use opentelemetry::KeyValue;
use pokedex_drops_rs::catalogue::{self, Species};
use pokedex_drops_rs::geo::{bearing_deg, compass, distance_m};
use pokedex_drops_rs::otel::{self, RequestSpan};
use pokedex_drops_rs::rules::{Attempt, check};
use pokedex_drops_rs::store::{Store, device_hash};
use pokedex_drops_rs::{obs, spawn};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

struct App {
    seed: Vec<u8>,
    species: Vec<Species>,
    store: Mutex<Store>,
    fixed_now: Option<u64>,
}

impl App {
    fn now(&self) -> u64 {
        self.fixed_now.unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0)
        })
    }
}

type Shared = Arc<App>;

#[derive(Deserialize)]
struct Here {
    lat: f64,
    lng: f64,
}

fn valid(lat: f64, lng: f64) -> bool {
    lat.is_finite()
        && lng.is_finite()
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lng)
}

fn bad(msg: &str) -> (StatusCode, Json<Value>) {
    (
        StatusCode::UNPROCESSABLE_ENTITY,
        Json(json!({"detail": msg})),
    )
}

async fn health(State(app): State<Shared>) -> Json<Value> {
    Json(json!({"status": "ok", "species": app.species.len(), "window_s": spawn::WINDOW_S}))
}

async fn drops(
    State(app): State<Shared>,
    headers: HeaderMap,
    Query(here): Query<Here>,
) -> (StatusCode, Json<Value>) {
    if !valid(here.lat, here.lng) {
        return bad("lat must be -90..90 and lng -180..180");
    }
    let span = RequestSpan::start(
        "drops",
        headers.get("traceparent").and_then(|v| v.to_str().ok()),
    );
    let now = app.now();
    let Some((_, list)) = span.stage("drops.spawn", || {
        spawn::nearby(&app.seed, here.lat, here.lng, now, &app.species)
    }) else {
        span.finish(here.lat, here.lng, "not-a-location", &[]);
        return bad("not a location");
    };
    let mut out: Vec<Value> = list
        .iter()
        .map(|d| {
            let to = (d.lat, d.lng);
            let metres = distance_m((here.lat, here.lng), to);
            json!({
                "id": d.id, "species_id": d.species_id, "species": d.species,
                "lat": d.lat, "lng": d.lng, "expires_at": d.expires_at,
                "distance_m": metres.round(), "direction": compass(bearing_deg((here.lat, here.lng), to)),
                "in_range": metres <= pokedex_drops_rs::rules::RANGE_M,
            })
        })
        .collect();
    out.sort_by(|a, b| {
        a["distance_m"]
            .as_f64()
            .partial_cmp(&b["distance_m"].as_f64())
            .unwrap()
    });
    let trace_id = span.finish(
        here.lat,
        here.lng,
        "listed",
        &[KeyValue::new("drops.count", out.len() as i64)],
    );
    eprintln!(
        "{}",
        obs::log_line(
            "drops",
            here.lat,
            here.lng,
            &format!("{} drops", out.len()),
            &trace_id
        )
    );
    (
        StatusCode::OK,
        Json(json!({"now": now, "drops": out, "trace_id": trace_id})),
    )
}

#[derive(Deserialize)]
struct CatchRequest {
    drop_id: String,
    lat: f64,
    lng: f64,
}

async fn catch(
    State(app): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<CatchRequest>,
) -> (StatusCode, Json<Value>) {
    if !valid(body.lat, body.lng) || body.drop_id.len() > 64 {
        return bad("drop_id up to 64 characters; lat -90..90, lng -180..180");
    }
    let Some(token) = headers
        .get("x-device")
        .and_then(|v| v.to_str().ok())
        .filter(|t| (16..=128).contains(&t.len()))
    else {
        return bad("x-device header (16-128 characters) is required");
    };
    let device = device_hash(token);
    let span = RequestSpan::start(
        "catch",
        headers.get("traceparent").and_then(|v| v.to_str().ok()),
    );
    let now = app.now();
    let store = app.store.lock().expect("store");
    let attempt = Attempt {
        drop_id: &body.drop_id,
        lat: body.lat,
        lng: body.lng,
        now,
        already_caught: store.caught(&body.drop_id, &device).unwrap_or(false),
        last: store.last(&device).ok().flatten(),
    };
    let result = match span.stage("catch.rules", || check(&app.seed, &app.species, &attempt)) {
        Ok(d) => match span.stage("catch.store", || {
            store.record(&d.id, &device, now, d.lat, d.lng, &d.species)
        }) {
            Ok(true) => Ok(d),
            _ => Err(pokedex_drops_rs::rules::Reject::AlreadyCaught),
        },
        Err(r) => Err(r),
    };
    drop(store);
    let outcome = result
        .as_ref()
        .map(|_| "caught")
        .unwrap_or_else(|r| r.as_str());
    let trace_id = span.finish(body.lat, body.lng, outcome, &[]);
    eprintln!(
        "{}",
        obs::log_line("catch", body.lat, body.lng, outcome, &trace_id)
    );
    match result {
        Ok(d) => (
            StatusCode::OK,
            Json(
                json!({"caught": true, "species": d.species, "species_id": d.species_id, "trace_id": trace_id}),
            ),
        ),
        Err(r) => (
            StatusCode::CONFLICT,
            Json(json!({"caught": false, "reason": r.as_str(), "trace_id": trace_id})),
        ),
    }
}

fn router(app: Shared) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/drops", get(drops))
        .route("/catch", post(catch))
        .with_state(app)
}

#[tokio::main]
async fn main() {
    let path = std::env::var("CATALOGUE_PATH").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/../search/data/creatures.json").into()
    });
    let species = catalogue::load(&std::fs::read_to_string(&path).expect("catalogue"))
        .expect("catalogue json");
    let store = Store::open(&std::env::var("DROPS_DB").unwrap_or_else(|_| "drops.sqlite".into()))
        .expect("database");
    let app = Arc::new(App {
        seed: std::env::var("DROPS_SEED")
            .unwrap_or_else(|_| "dev-seed".into())
            .into_bytes(),
        species,
        store: Mutex::new(store),
        fixed_now: std::env::var("DROPS_FIXED_NOW")
            .ok()
            .and_then(|v| v.parse().ok()),
    });
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(5350);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .expect("bind");
    let tracing = otel::init_tracing();
    println!(
        "pokedex-drops-rs on http://127.0.0.1:{port} (spans {})",
        if tracing.is_some() {
            "exported over OTLP"
        } else {
            "not exported"
        }
    );
    axum::serve(listener, router(app))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("serve");
    if let Some(provider) = tracing {
        let _ = provider.shutdown();
    }
}
