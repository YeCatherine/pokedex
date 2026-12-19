//! The built-in hashing embedder (port of embed.py): word and character-trigram
//! features hashed with BLAKE2b (8-byte digest) into 512 dimensions.

use crate::text::terms;
use blake2::{Blake2b, Digest, digest::consts::U8};

pub const DIM: usize = 512;

fn bucket(feature: &str) -> (usize, f64) {
    let digest = Blake2b::<U8>::digest(feature.as_bytes());
    let value = u64::from_be_bytes(digest.into());
    (
        (value % DIM as u64) as usize,
        if (value >> 63) & 1 == 1 { 1.0 } else { -1.0 },
    )
}

pub fn embed(text: &str) -> Vec<f64> {
    let mut vector = vec![0.0; DIM];
    for term in terms(text) {
        let mut features = vec![(format!("w:{term}"), 2.0)];
        let padded: Vec<char> = format!("#{term}#").chars().collect();
        for i in 0..padded.len().saturating_sub(2) {
            features.push((
                format!("c:{}", padded[i..i + 3].iter().collect::<String>()),
                1.0,
            ));
        }
        for (feature, weight) in features {
            let (index, sign) = bucket(&feature);
            vector[index] += sign * weight;
        }
    }
    let norm = vector.iter().map(|v| v * v).sum::<f64>().sqrt();
    let norm = if norm == 0.0 { 1.0 } else { norm };
    vector.iter().map(|v| v / norm).collect()
}

pub fn cosine(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
