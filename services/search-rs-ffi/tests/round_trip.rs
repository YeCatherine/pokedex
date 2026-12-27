//! The exported functions, called as the phone apps call them: a catalogue as
//! JSON in, typed hits out, the same top 5 as the Python reference on every eval
//! question (evals/golden/top10.json).

use pokedex_search_rs_ffi::{Index, SearchError, decide, load, load_bundled};
use serde_json::Value;

const FIXTURES: &str = include_str!("../../search/data/creatures.json");
const GOLDEN: &str = include_str!("../../search/evals/golden/top10.json");

#[test]
fn same_top5_as_python_on_every_eval_question() {
    let index = load(FIXTURES.to_string()).unwrap();
    let golden: Vec<Value> = serde_json::from_str(GOLDEN).unwrap();
    assert_eq!(golden.len(), 142);
    let mut differ = Vec::new();
    for case in &golden {
        let q = case["q"].as_str().unwrap();
        let got: Vec<String> = index
            .search(q.to_string(), 5)
            .into_iter()
            .map(|h| h.name)
            .collect();
        let want: Vec<String> = case["names"]
            .as_array()
            .unwrap()
            .iter()
            .take(5)
            .map(|n| n.as_str().unwrap().to_string())
            .collect();
        if got != want {
            differ.push(format!("{q:?}: rust {got:?}, python {want:?}"));
        }
    }
    assert!(
        differ.is_empty(),
        "{} of 142 differ:\n{}",
        differ.len(),
        differ.join("\n")
    );
}

#[test]
fn hits_carry_id_name_score_and_why() {
    let index = load(FIXTURES.to_string()).unwrap();
    let hits = index.search("Fernlynx".to_string(), 3);
    assert_eq!(hits[0].name, "fernlynx");
    assert_eq!(hits[0].id, 1);
    assert!(hits[0].score > 0.0);
    assert!(!hits[0].why.is_empty());
    assert!(hits.len() <= 3);
}

#[test]
fn a_broken_catalogue_is_an_error_not_a_crash() {
    match load("{not json".to_string()) {
        Err(SearchError::Catalogue { message }) => assert!(!message.is_empty()),
        Ok(_) => panic!("broken JSON loaded"),
    }
    assert_eq!(load("[]".to_string()).unwrap().size(), 0);
}

#[test]
fn the_bundled_catalogue_is_the_real_one() {
    let index: std::sync::Arc<Index> = load_bundled();
    assert_eq!(index.size(), 1025);
    let first: Vec<String> = index
        .search("squirtle".to_string(), 1)
        .into_iter()
        .map(|h| h.name)
        .collect();
    assert_eq!(first, ["squirtle"]);
}

#[test]
fn decide_makes_the_python_call_on_every_eval_question() {
    let golden: Vec<Value> =
        serde_json::from_str(include_str!("../../search/evals/golden/decisions.json")).unwrap();
    assert_eq!(golden.len(), 142);
    let differ: Vec<String> = golden
        .iter()
        .filter_map(|case| {
            let q = case["q"].as_str().unwrap();
            let d = decide(q.to_string());
            let same = d.intent == case["intent"].as_str().unwrap()
                && d.confidence == case["confidence"].as_f64().unwrap()
                && d.needs_llm == (case["intent"] == "describe");
            (!same).then(|| {
                format!(
                    "{q:?}: rust {} {}, python {} {}",
                    d.intent, d.confidence, case["intent"], case["confidence"]
                )
            })
        })
        .collect();
    assert!(
        differ.is_empty(),
        "{} of 142 differ:\n{}",
        differ.len(),
        differ.join("\n")
    );
}
