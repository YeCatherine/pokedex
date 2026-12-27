//! The catalogue (services/search/data/creatures.json, shared with the Python service).

use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Move {
    pub name: String,
    pub power: i64,
    #[serde(rename = "type")]
    pub kind: String,
    pub damage_class: String,
    pub effect: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Evolution {
    pub item: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Creature {
    pub id: i64,
    pub name: String,
    pub display_name: String,
    pub types: Vec<String>,
    pub abilities: Vec<String>,
    pub moves: Vec<Move>,
    pub stats: BTreeMap<String, i64>,
    pub height: i64,
    pub weight: i64,
    pub evolves_from: Option<String>,
    pub evolves_to: Vec<String>,
    pub evolution: Option<Evolution>,
    // Only the real catalogue has these: what the species is called and looks like.
    pub genus: Option<String>,
    pub color: Option<String>,
    pub shape: Option<String>,
    pub habitat: Option<String>,
}

impl Creature {
    pub fn evolution_item(&self) -> Option<&str> {
        self.evolution.as_ref().and_then(|e| e.item.as_deref())
    }

    /// What lexical and vector search index: names, types, abilities, genus, looks, moves, evolution.
    pub fn text(&self) -> String {
        let mut parts: Vec<String> = vec![self.name.clone(), self.display_name.clone()];
        parts.extend(self.types.iter().cloned());
        parts.extend(self.types.iter().cloned());
        parts.extend(self.abilities.iter().cloned());
        let filled = |field: &Option<String>| field.clone().filter(|v| !v.is_empty());
        if let Some(genus) = filled(&self.genus) {
            parts.extend([genus.clone(), genus]);
        }
        parts.extend(
            [&self.color, &self.shape, &self.habitat]
                .into_iter()
                .filter_map(filled),
        );
        for m in &self.moves {
            parts.push(m.name.clone());
            parts.push(m.effect.clone());
        }
        if let Some(from) = &self.evolves_from {
            parts.push(format!("evolves from {from}"));
        }
        for target in &self.evolves_to {
            parts.push(format!("evolves into {target}"));
        }
        if let Some(item) = self.evolution_item() {
            parts.push(format!("evolves with item {item}"));
        }
        parts.join(" ")
    }

    /// A stat by name, or weight/height; 0 when unknown.
    pub fn stat(&self, stat: &str) -> i64 {
        match stat {
            "weight" => self.weight,
            "height" => self.height,
            other => self.stats.get(other).copied().unwrap_or(0),
        }
    }
}

pub fn load(path: &std::path::Path) -> Result<Vec<Creature>, String> {
    let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    parse(&raw).map_err(|e| format!("{}: {e}", path.display()))
}

/// The catalogue from JSON text (the desktop app embeds the file in its binary).
pub fn parse(json: &str) -> Result<Vec<Creature>, String> {
    serde_json::from_str(json).map_err(|e| e.to_string())
}

/// services/search/data/creatures.json relative to this crate, unless CORPUS_PATH says otherwise.
pub fn default_path() -> std::path::PathBuf {
    std::env::var_os("CORPUS_PATH")
        .map(Into::into)
        .unwrap_or_else(|| {
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../search/data/creatures.json")
        })
}
