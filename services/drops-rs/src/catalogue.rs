//! The species that can drop: the fictional catalogue the rest of the Pokédex uses.

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct Species {
    pub id: u32,
    pub name: String,
    pub stats: std::collections::BTreeMap<String, u32>,
}

impl Species {
    /// Sum of base stats; stronger species drop less often.
    pub fn total(&self) -> u32 {
        self.stats.values().sum()
    }
}

/// Spawn weight: inverse square of the stat total, so a 600-total species is
/// about 2.8 times rarer than a 360-total one. Tunable in one place.
pub fn weight(s: &Species) -> f64 {
    let t = f64::from(s.total().max(1)) / 100.0;
    1.0 / (t * t)
}

pub fn load(json: &str) -> Result<Vec<Species>, serde_json::Error> {
    let mut all: Vec<Species> = serde_json::from_str(json)?;
    all.sort_by_key(|s| s.id);
    Ok(all)
}
