//! The Rust decision model must make the Python one's call on every eval question:
//! same intent, same confidence (4 decimals) and the same probabilities to 1e-9
//! (evals/golden/decisions.json, written by `python -m pokedex_search.golden`
//! from the weights in data/decision-model.json; a Python test fails if either
//! goes stale).

use pokedex_search_rs::decision::DecisionModel;
use serde_json::Value;
use std::path::Path;

#[test]
fn same_decisions_as_python_on_every_eval_question() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../search");
    let model = DecisionModel::load(&root.join("data/decision-model.json")).unwrap();
    let golden: Vec<Value> = serde_json::from_str(
        &std::fs::read_to_string(root.join("evals/golden/decisions.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(golden.len(), 142);
    let mut differ = Vec::new();
    let mut worst = 0.0f64;
    for case in &golden {
        let q = case["q"].as_str().unwrap();
        let decision = model.decide(q);
        let mut close = true;
        for (intent, p) in model.probabilities(q) {
            let want = case["probabilities"][intent].as_f64().unwrap();
            worst = worst.max((p - want).abs());
            close &= (p - want).abs() <= 1e-9;
        }
        let same = decision.intent == case["intent"].as_str().unwrap()
            && decision.confidence == case["confidence"].as_f64().unwrap()
            && decision.needs_llm == (case["intent"] == "describe");
        if !(same && close) {
            differ.push(format!(
                "{q:?}: rust {} {} / python {} {}",
                decision.intent, decision.confidence, case["intent"], case["confidence"]
            ));
        }
    }
    println!("largest probability difference: {worst:e}");
    assert!(
        differ.is_empty(),
        "{} of 142 differ:\n{}",
        differ.len(),
        differ.join("\n")
    );
}
