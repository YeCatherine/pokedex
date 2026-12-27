//! The Rust port must give the Python service's exact top 10 and parsed filter for
//! every eval question (evals/golden/top10.json, over the 30 offline creatures) and for
//! questions about real species over the 1,025-species catalogue (top10-real.json).
//! `python -m pokedex_search.golden` writes both.

use pokedex_search_rs::{corpus, search::Searcher};
use serde_json::Value;
use std::path::Path;

#[test]
fn same_answers_as_python_on_every_eval_question() {
    assert_parity("data/creatures.json", "evals/golden/top10.json", 142);
}

#[test]
fn same_answers_as_python_over_the_real_catalogue() {
    assert_parity(
        "data/pokeapi-corpus.json",
        "evals/golden/top10-real.json",
        26,
    );
}

fn assert_parity(catalogue: &str, answers: &str, questions: usize) {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../search");
    let searcher = Searcher::new(corpus::load(&root.join(catalogue)).unwrap());
    let golden: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(root.join(answers)).unwrap()).unwrap();
    assert_eq!(golden.len(), questions);
    let mut differ = Vec::new();
    for case in &golden {
        let q = case["q"].as_str().unwrap();
        let result = searcher.search(q, 10);
        let names: Vec<&str> = result.hits.iter().map(|h| h.name.as_str()).collect();
        let parsed = serde_json::to_value(&result.parsed).unwrap();
        let want: Vec<&str> = case["names"]
            .as_array()
            .unwrap()
            .iter()
            .map(|n| n.as_str().unwrap())
            .collect();
        if names != want || parsed != case["parsed"] {
            differ.push(format!(
                "{q:?}\n  rust   {names:?} {parsed}\n  python {want:?} {}",
                case["parsed"]
            ));
        }
    }
    assert!(
        differ.is_empty(),
        "{} of {questions} differ:\n{}",
        differ.len(),
        differ.join("\n")
    );
}
