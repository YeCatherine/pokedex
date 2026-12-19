//! Pokédex desktop: the web UI, with Ask answered by the Rust search engine running
//! in this process over a catalogue compiled into the binary, so it works offline.

use pokedex_search_rs::{corpus, search::Searcher, trace};
use serde_json::{Value, json};
use std::sync::LazyLock;

#[cfg(feature = "smoke")]
mod smoke;

static CATALOGUE: &str = include_str!("../../../services/search/data/creatures.json");

static ENGINE: LazyLock<Searcher> =
    LazyLock::new(|| Searcher::new(corpus::parse(CATALOGUE).expect("bundled catalogue is valid")));

/// Same validation and answer shape as POST /search on the search services.
pub fn answer(q: &str, k: usize) -> Result<Value, String> {
    let length = q.trim().chars().count();
    if length == 0 || length > 200 || !(1..=30).contains(&k) {
        return Err("q must be 1-200 characters and k 1-30".into());
    }
    let mut out = serde_json::to_value(ENGINE.search(q, k)).map_err(|e| e.to_string())?;
    out["trace_id"] = json!(trace::trace_id(None));
    Ok(out)
}

#[tauri::command]
fn search(q: String, k: usize) -> Result<Value, String> {
    answer(&q, k)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    LazyLock::force(&ENGINE);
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
    use super::answer;

    #[test]
    fn answers_from_the_bundled_catalogue_without_a_network() {
        let out = answer("a ghost that strikes from the shadows", 10).unwrap();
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
        assert!(answer("   ", 10).is_err());
        assert!(answer(&"x".repeat(201), 10).is_err());
        assert!(answer("ripplet", 0).is_err());
        assert!(answer("ripplet", 31).is_err());
    }
}
