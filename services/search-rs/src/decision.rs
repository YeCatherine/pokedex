//! Decision model (port of gateway/decision.py): says what kind of question this is,
//! and so whether a language model should re-rank the answer.
//!
//! Python trains the model (character n-grams + logistic regression) and
//! exports its weights to `services/search/data/decision-model.json`; this
//! module only runs it. A question becomes char_wb n-grams of its lowercased
//! words, each counted n-gram weighs `(1 + ln count) * idf`, the vector is L2
//! normalised, and the intent probabilities are the softmax of its dot product
//! with each intent's weights plus the intercept. That is scikit-learn's
//! `TfidfVectorizer(analyzer="char_wb", sublinear_tf=True)` followed by
//! `LogisticRegression.predict_proba`; `tests/decision_parity.rs` holds it to
//! Python's answers on every eval question.

use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};

/// One decision: the most likely intent and its probability, rounded like Python's.
#[derive(Debug, Clone, PartialEq)]
pub struct Decision {
    pub intent: String,
    pub confidence: f64,
    /// Only some intents (describe questions) are worth a model call.
    pub needs_llm: bool,
}

#[derive(Deserialize)]
struct Export {
    name: String,
    ngram_range: [usize; 2],
    classes: Vec<String>,
    intercept: Vec<f64>,
    needs_llm: Vec<String>,
    features: HashMap<String, Vec<f64>>,
}

struct Feature {
    idf: f64,
    weights: Vec<f64>,
}

pub struct DecisionModel {
    pub name: String,
    pub classes: Vec<String>,
    low: usize,
    high: usize,
    intercept: Vec<f64>,
    needs_llm: Vec<String>,
    features: HashMap<String, Feature>,
}

/// Python's `str.split()` whitespace: Rust's, plus the four ASCII separators U+001C..U+001F.
fn is_python_space(c: char) -> bool {
    c.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&c)
}

/// scikit-learn's `_char_wb_ngrams`: n-grams inside each space-padded word; a word no
/// longer than n counts once, as itself, and ends the longer sizes for that word.
pub fn char_wb_ngrams(text: &str, low: usize, high: usize) -> Vec<String> {
    let lower = text.to_lowercase();
    let mut out = Vec::new();
    for word in lower.split(is_python_space).filter(|w| !w.is_empty()) {
        let padded: Vec<char> = std::iter::once(' ')
            .chain(word.chars())
            .chain(std::iter::once(' '))
            .collect();
        for n in low..=high {
            if padded.len() <= n {
                out.push(padded.iter().collect());
                break;
            }
            for start in 0..=padded.len() - n {
                out.push(padded[start..start + n].iter().collect());
            }
        }
    }
    out
}

/// Python's `round(x, 4)` for the probabilities that occur here: the decimal
/// formatter rounds the exact binary value, as Python does.
fn round4(x: f64) -> f64 {
    format!("{x:.4}").parse().unwrap_or(x)
}

impl DecisionModel {
    /// The model from its exported JSON (the desktop app embeds the file in its binary).
    pub fn from_json(json: &str) -> Result<Self, String> {
        let export: Export = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let width = export.classes.len();
        if width == 0 || export.intercept.len() != width {
            return Err(format!(
                "{} classes but {} intercepts",
                width,
                export.intercept.len()
            ));
        }
        let [low, high] = export.ngram_range;
        if low == 0 || low > high {
            return Err(format!("bad n-gram range {low}..{high}"));
        }
        let mut features = HashMap::with_capacity(export.features.len());
        for (gram, row) in export.features {
            if row.len() != width + 1 {
                return Err(format!(
                    "{gram:?}: {} numbers, expected idf + {width} weights",
                    row.len()
                ));
            }
            let weights = row[1..].to_vec();
            features.insert(
                gram,
                Feature {
                    idf: row[0],
                    weights,
                },
            );
        }
        Ok(Self {
            name: export.name,
            classes: export.classes,
            low,
            high,
            intercept: export.intercept,
            needs_llm: export.needs_llm,
            features,
        })
    }

    pub fn load(path: &std::path::Path) -> Result<Self, String> {
        let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        Self::from_json(&raw).map_err(|e| format!("{}: {e}", path.display()))
    }

    /// Each intent's probability, in the model's class order.
    pub fn probabilities(&self, question: &str) -> Vec<(&str, f64)> {
        // Known n-grams only, in sorted order: scikit-learn's column order, so the
        // sums below add in the same order as its sparse dot product.
        let mut counts: BTreeMap<String, u32> = BTreeMap::new();
        for gram in char_wb_ngrams(question, self.low, self.high) {
            if self.features.contains_key(&gram) {
                *counts.entry(gram).or_default() += 1;
            }
        }
        let tfidf: Vec<(&Feature, f64)> = counts
            .iter()
            .map(|(gram, &count)| {
                let feature = &self.features[gram];
                (feature, (1.0 + f64::from(count).ln()) * feature.idf)
            })
            .collect();
        let norm = tfidf.iter().map(|(_, v)| v * v).sum::<f64>().sqrt();
        let norm = if norm == 0.0 { 1.0 } else { norm };
        let scores: Vec<f64> = self
            .intercept
            .iter()
            .enumerate()
            .map(|(k, b)| {
                tfidf
                    .iter()
                    .map(|(f, v)| v / norm * f.weights[k])
                    .sum::<f64>()
                    + b
            })
            .collect();
        let top = scores.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let exp: Vec<f64> = scores.iter().map(|s| (s - top).exp()).collect();
        let total: f64 = exp.iter().sum();
        self.classes
            .iter()
            .map(String::as_str)
            .zip(exp.iter().map(|e| e / total))
            .collect()
    }

    pub fn decide(&self, question: &str) -> Decision {
        let probabilities = self.probabilities(question);
        // First maximum on ties, like numpy's argmax.
        let (intent, p) =
            probabilities.iter().fold(
                probabilities[0],
                |best, &x| if x.1 > best.1 { x } else { best },
            );
        Decision {
            intent: intent.to_string(),
            confidence: round4(p),
            needs_llm: self.needs_llm.iter().any(|n| n == intent),
        }
    }
}

/// services/search/data/decision-model.json relative to this crate.
pub fn default_path() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../search/data/decision-model.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ngrams_follow_scikit_learn_char_wb() {
        // " a " is no longer than 3, so it counts once at n=3 and stops there.
        assert_eq!(
            char_wb_ngrams("A  bc", 2, 4),
            [" a", "a ", " a ", " b", "bc", "c ", " bc", "bc ", " bc "]
        );
        assert_eq!(char_wb_ngrams(" \t\u{1f} ", 2, 4), Vec::<String>::new());
        assert_eq!(char_wb_ngrams("Évo", 2, 2), [" é", "év", "vo", "o "]);
    }

    #[test]
    fn rounds_to_four_decimals_like_python() {
        assert_eq!(round4(0.790_387_662_616_384_7), 0.7904);
        assert_eq!(round4(0.25), 0.25);
    }

    #[test]
    fn rejects_an_export_that_does_not_fit_its_classes() {
        let bad = r#"{"name":"x","ngram_range":[2,4],"classes":["a","b"],"intercept":[0,0],
            "needs_llm":["a"],"features":{" a":[1.0,0.5]}}"#;
        assert!(
            DecisionModel::from_json(bad)
                .err()
                .unwrap()
                .contains("expected idf + 2")
        );
        let empty = r#"{"name":"x","ngram_range":[2,4],"classes":["a","b"],"intercept":[0,0],
            "needs_llm":["a"],"features":{}}"#;
        let model = DecisionModel::from_json(empty).unwrap();
        // No known n-gram: the intercepts alone decide, ties go to the first class.
        let d = model.decide("zzz");
        assert_eq!(
            (d.intent.as_str(), d.confidence, d.needs_llm),
            ("a", 0.5, true)
        );
    }
}
