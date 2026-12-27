//! The exported functions, called as the phone apps call them: a catalogue as
//! JSON in, typed hits out, the same answers as the Python reference: the top 5 on
//! every eval question (evals/golden/top10.json) and the top 10 on every question
//! about real species (top10-real.json).

use pokedex_search_rs_ffi::{Index, SearchError, decide, load, load_bundled};
use serde_json::Value;

const FIXTURES: &str = include_str!("../../search/data/creatures.json");
const GOLDEN: &str = include_str!("../../search/evals/golden/top10.json");
const REAL: &str = include_str!("../../search/data/pokeapi-corpus.json");
const GOLDEN_REAL: &str = include_str!("../../search/evals/golden/top10-real.json");

fn assert_golden(index: &Index, golden: &str, questions: usize, k: u32) {
    let golden: Vec<Value> = serde_json::from_str(golden).unwrap();
    assert_eq!(golden.len(), questions);
    let mut differ = Vec::new();
    for case in &golden {
        let q = case["q"].as_str().unwrap();
        let got = names(index, q, k);
        let want: Vec<&str> = case["names"]
            .as_array()
            .unwrap()
            .iter()
            .take(k as usize)
            .map(|n| n.as_str().unwrap())
            .collect();
        if got != want {
            differ.push(format!("{q:?}: rust {got:?}, python {want:?}"));
        }
    }
    assert!(
        differ.is_empty(),
        "{} of {questions} differ:\n{}",
        differ.len(),
        differ.join("\n")
    );
}

fn names(index: &Index, query: &str, k: u32) -> Vec<String> {
    index
        .search(query.to_string(), k)
        .into_iter()
        .map(|h| h.name)
        .collect()
}

#[test]
fn same_top5_as_python_on_every_eval_question() {
    assert_golden(&load(FIXTURES.to_string()).unwrap(), GOLDEN, 142, 5);
}

#[test]
fn same_top10_as_python_over_the_real_catalogue_given_as_json() {
    let index = load(REAL.to_string()).unwrap();
    assert_eq!(index.size(), 1025);
    assert_golden(&index, GOLDEN_REAL, 26, 10);
}

#[test]
fn same_top10_as_python_over_the_bundled_catalogue() {
    assert_golden(&load_bundled(), GOLDEN_REAL, 26, 10);
}

#[test]
fn finds_real_species_by_colour_and_genus() {
    // Colour and genus are fields only the real catalogue has.
    let index = load_bundled();
    assert_eq!(names(&index, "blue turtle", 1), ["squirtle"]);
    let mice = names(&index, "electric mouse", 10);
    assert!(mice.contains(&"pikachu".to_string()), "{mice:?}");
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
fn ids_cross_as_javascript_numbers() {
    // A 64-bit integer reaches JavaScript as a bigint, which is not the id the
    // rest of the app uses.
    let index = load(FIXTURES.to_string()).unwrap();
    let id: u32 = index.search("Fernlynx".to_string(), 1)[0].id;
    assert_eq!(id, 1);
    match load(FIXTURES.replacen("\"id\": 1,", "\"id\": -1,", 1)) {
        Err(SearchError::Catalogue { message }) => assert!(message.contains("-1"), "{message}"),
        Ok(_) => panic!("a negative id loaded"),
    }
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
