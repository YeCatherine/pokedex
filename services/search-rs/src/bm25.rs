//! Okapi BM25 over the catalogue's index terms (port of bm25.py).

use std::collections::{HashMap, HashSet};

pub struct Bm25 {
    k1: f64,
    b: f64,
    tf: Vec<HashMap<String, f64>>,
    lengths: Vec<f64>,
    avg: f64,
    idf: HashMap<String, f64>,
}

impl Bm25 {
    pub fn new(documents: &[Vec<String>]) -> Self {
        let n = documents.len() as f64;
        let tf = documents
            .iter()
            .map(|doc| {
                let mut counts = HashMap::new();
                for term in doc {
                    *counts.entry(term.clone()).or_insert(0.0) += 1.0;
                }
                counts
            })
            .collect();
        let lengths: Vec<f64> = documents.iter().map(|d| d.len() as f64).collect();
        let avg = lengths.iter().sum::<f64>() / n.max(1.0);
        let mut df: HashMap<String, f64> = HashMap::new();
        for doc in documents {
            for term in doc.iter().collect::<HashSet<_>>() {
                *df.entry(term.clone()).or_insert(0.0) += 1.0;
            }
        }
        let idf = df
            .into_iter()
            .map(|(t, f)| (t, (1.0 + (n - f + 0.5) / (f + 0.5)).ln()))
            .collect();
        Self {
            k1: 1.2,
            b: 0.75,
            tf,
            lengths,
            avg,
            idf,
        }
    }

    pub fn scores(&self, query: &[String]) -> Vec<f64> {
        self.tf
            .iter()
            .zip(&self.lengths)
            .map(|(tf, length)| {
                let mut score = 0.0;
                for term in query {
                    if let Some(f) = tf.get(term) {
                        let norm = f + self.k1 * (1.0 - self.b + self.b * length / self.avg);
                        score += self.idf[term] * f * (self.k1 + 1.0) / norm;
                    }
                }
                score
            })
            .collect()
    }
}
