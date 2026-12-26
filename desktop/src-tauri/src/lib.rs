//! Pokédex desktop: the web UI, with Ask answered by the Rust search engine running
//! in this process over a catalogue compiled into the binary, so it works offline.
//! The decision model decides, offline too, whether a question is worth a model
//! call; if so, a model on this machine re-ranks the best matches when one
//! answers in time, and the retrieval order stays (with a note) when none does.

use pokedex_search_rs::decision::DecisionModel;
use pokedex_search_rs::rerank::Reranker;
use pokedex_search_rs::{corpus, search::Searcher, trace};
use serde_json::{Value, json};
use std::sync::LazyLock;

mod local_model;
pub use local_model::{LocalReranker, Off, fallback_note, is_loopback};

#[cfg(feature = "smoke")]
mod smoke;

static CATALOGUE: &str = include_str!("../../../services/search/data/creatures.json");
static DECISION_MODEL: &str = include_str!("../../../services/search/data/decision-model.json");

static ENGINE: LazyLock<Searcher> =
    LazyLock::new(|| Searcher::new(corpus::parse(CATALOGUE).expect("bundled catalogue is valid")));

static ROUTER: LazyLock<DecisionModel> = LazyLock::new(|| {
    DecisionModel::from_json(DECISION_MODEL).expect("bundled decision model is valid")
});

/// The local model from the environment, read once; a refused setting turns re-ranking off.
static LOCAL: LazyLock<Option<LocalReranker>> = LazyLock::new(|| {
    LocalReranker::from_env(|key| std::env::var(key).ok()).unwrap_or_else(|e| {
        eprintln!("local re-ranking off: {e}");
        None
    })
});

/// Same validation and answer shape as POST /search on the search services, with the
/// decision model's `route` and the re-rank call in `llm`.
pub fn answer_with(q: &str, k: usize, reranker: Option<&dyn Reranker>) -> Result<Value, String> {
    let length = q.trim().chars().count();
    if length == 0 || length > 200 || !(1..=30).contains(&k) {
        return Err("q must be 1-200 characters and k 1-30".into());
    }
    let result = ENGINE.search_routed(q, k, &ROUTER, Some(reranker.unwrap_or(&Off)));
    let mut out = serde_json::to_value(&result).map_err(|e| e.to_string())?;
    // The Ask page shows each match's reasons, so the first one says why the order
    // is the retrieval one when the question was worth a model call.
    if let Some(error) = result.llm.as_ref().and_then(|l| l.error.as_deref())
        && let Some(why) = out.pointer_mut("/hits/0/why").and_then(Value::as_array_mut)
    {
        why.push(json!(fallback_note(error)));
    }
    out["trace_id"] = json!(trace::trace_id(None));
    Ok(out)
}

pub fn answer(q: &str, k: usize) -> Result<Value, String> {
    answer_with(q, k, LOCAL.as_ref().map(|r| r as &dyn Reranker))
}

/// Async, so a slow model never blocks the window: the search runs on a worker thread.
#[tauri::command]
async fn search(q: String, k: usize) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || answer(&q, k))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    LazyLock::force(&ENGINE);
    LazyLock::force(&ROUTER);
    LazyLock::force(&LOCAL);
    let builder = tauri::Builder::default();
    #[cfg(not(feature = "smoke"))]
    let builder = builder.invoke_handler(tauri::generate_handler![search]);
    #[cfg(feature = "smoke")]
    let builder = smoke::install(builder)
        .invoke_handler(tauri::generate_handler![search, smoke::smoke_report]);
    builder
        .run(tauri::generate_context!())
        .expect("error while running the Pokédex desktop app");
}

#[cfg(test)]
mod tests {
    use super::answer_with;

    #[test]
    fn answers_from_the_bundled_catalogue_without_a_network() {
        let out = answer_with("a ghost that strikes from the shadows", 10, None).unwrap();
        let names: Vec<&str> = out["hits"]
            .as_array()
            .unwrap()
            .iter()
            .map(|h| h["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, ["shadewisp", "owlumen"]);
        assert_eq!(out["parsed"]["types"][0], "shade");
        assert_eq!(out["trace_id"].as_str().unwrap().len(), 32);
    }

    #[test]
    fn rejects_what_the_services_reject() {
        assert!(answer_with("   ", 10, None).is_err());
        assert!(answer_with(&"x".repeat(201), 10, None).is_err());
        assert!(answer_with("ripplet", 0, None).is_err());
        assert!(answer_with("ripplet", 31, None).is_err());
    }
}
