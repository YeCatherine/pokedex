//! In-process latency of Searcher::search on the 142 eval questions, same method as the
//! Python compare (one query at a time, after a warm-up), plus start-up (index build) time.
//!
//!   cargo run --release --bin bench

use pokedex_search_rs::{corpus, search::Searcher};
use serde_json::Value;
use std::time::Instant;

fn percentile(sorted: &[f64], p: f64) -> f64 {
    let i = ((sorted.len() - 1) as f64 * p / 100.0).round() as usize;
    sorted[i]
}

fn main() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../search");
    let start = Instant::now();
    let searcher = Searcher::new(corpus::load(&root.join("data/creatures.json")).unwrap());
    let build_ms = start.elapsed().as_secs_f64() * 1000.0;
    let questions: Vec<String> = std::fs::read_to_string(root.join("evals/queries.jsonl"))
        .unwrap()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            serde_json::from_str::<Value>(l).unwrap()["q"]
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
    for q in &questions {
        searcher.search(q, 10);
    }
    let rounds = 20;
    let mut ms = Vec::with_capacity(questions.len() * rounds);
    for _ in 0..rounds {
        for q in &questions {
            let t = Instant::now();
            std::hint::black_box(searcher.search(q, 10));
            ms.push(t.elapsed().as_secs_f64() * 1000.0);
        }
    }
    ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!(
        "{}",
        serde_json::json!({
            "implementation": "rust",
            "questions": questions.len(),
            "samples": ms.len(),
            "index_build_ms": (build_ms * 1000.0).round() / 1000.0,
            "p50_ms": (percentile(&ms, 50.0) * 1000.0).round() / 1000.0,
            "p99_ms": (percentile(&ms, 99.0) * 1000.0).round() / 1000.0,
        })
    );
}
