//! Natural-language query -> typed filter (port of query.py; same rules, same output).

use crate::corpus::Creature;
use crate::text::{catalogue_type, edit_distance, is_stop, words};
use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::LazyLock;

/// Base stat (out of about 100) that "fast", "strong" and the like mean.
pub const HIGH: i64 = 75;

const ADJECTIVES: [(&str, &str); 12] = [
    ("fast", "speed"),
    ("quick", "speed"),
    ("speedy", "speed"),
    ("strong", "attack"),
    ("powerful", "attack"),
    ("hard-hitting", "attack"),
    ("tough", "defense"),
    ("sturdy", "defense"),
    ("defensive", "defense"),
    ("tanky", "defense"),
    ("healthy", "hp"),
    ("bulky", "hp"),
];
const SUPERLATIVES: [(&str, &str); 8] = [
    ("fastest", "speed"),
    ("quickest", "speed"),
    ("strongest", "attack"),
    ("toughest", "defense"),
    ("sturdiest", "defense"),
    ("heaviest", "weight"),
    ("tallest", "height"),
    ("biggest", "height"),
];

fn lookup(table: &[(&str, &'static str)], word: &str) -> Option<&'static str> {
    table.iter().find(|(w, _)| *w == word).map(|(_, s)| *s)
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct ParsedQuery {
    pub text: String,
    pub names: Vec<String>,
    pub types: Vec<String>,
    pub r#move: Option<String>,
    pub ability: Option<String>,
    pub min_stats: BTreeMap<String, i64>,
    pub sort_by: Option<String>,
    pub evolves_from: Option<String>,
    pub evolves_into: Option<String>,
    pub evolves_with_item: bool,
}

impl ParsedQuery {
    pub fn unparsed(query: &str) -> Self {
        Self {
            text: query.to_string(),
            ..Self::default()
        }
    }

    pub fn structured(&self) -> bool {
        !self.types.is_empty()
            || self.r#move.is_some()
            || self.ability.is_some()
            || !self.min_stats.is_empty()
            || self.sort_by.is_some()
            || self.evolves_from.is_some()
            || self.evolves_into.is_some()
            || self.evolves_with_item
    }
}

/// The option closest to `word` (first one on a tie), if within `limit` edits.
fn closest(word: &str, options: &[&str], limit: usize) -> Option<String> {
    let mut best: Option<(&str, usize)> = None;
    for option in options {
        let d = edit_distance(word, option, limit);
        if best.is_none_or(|(_, b)| d < b) {
            best = Some((option, d));
        }
    }
    best.filter(|(_, d)| *d <= limit)
        .map(|(o, _)| o.to_string())
}

macro_rules! pattern {
    ($name:ident, $re:literal) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($re).unwrap());
    };
}
pattern!(
    FROM_A,
    r"(?:what does|what do) (?P<n>[a-z-]+) evolve (?:into|to)"
);
pattern!(
    FROM_B,
    r"(?:evolutions? of|evolves? from|evolved from|next form of) (?P<n>[a-z-]+)"
);
pattern!(
    INTO_A,
    r"(?:what|which) (?:creature )?evolves? (?:into|to) (?P<n>[a-z-]+)"
);
pattern!(INTO_B, r"(?:pre-?evolution of|before) (?P<n>[a-z-]+)");
pattern!(
    WITH_ITEM,
    r"\b(?:with|using|by) an? (?:item|stone)\b|\bitem evolution\b"
);

pub fn parse(query: &str, catalogue: &[Creature]) -> ParsedQuery {
    let names: Vec<&str> = catalogue.iter().map(|c| c.name.as_str()).collect();
    let moves: BTreeSet<&str> = catalogue
        .iter()
        .flat_map(|c| c.moves.iter().map(|m| m.name.as_str()))
        .collect();
    let abilities: BTreeSet<&str> = catalogue
        .iter()
        .flat_map(|c| c.abilities.iter().map(String::as_str))
        .collect();
    let q = query.to_lowercase().trim().to_string();
    let mut out = ParsedQuery::default();
    let mut used: HashSet<String> = HashSet::new();

    let creature_after = |re: &Regex, used: &mut HashSet<String>| -> Option<String> {
        let caps = re.captures(&q)?;
        let found = closest(&caps["n"], &names, 2);
        if found.is_some() {
            used.extend(words(&caps[0]));
        }
        found
    };
    out.evolves_from =
        creature_after(&FROM_A, &mut used).or_else(|| creature_after(&FROM_B, &mut used));
    out.evolves_into =
        creature_after(&INTO_A, &mut used).or_else(|| creature_after(&INTO_B, &mut used));
    if WITH_ITEM.is_match(&q) {
        out.evolves_with_item = true;
        for w in [
            "with",
            "using",
            "by",
            "a",
            "an",
            "item",
            "stone",
            "evolve",
            "evolves",
            "evolution",
        ] {
            used.insert(w.to_string());
        }
    }

    let types: HashSet<&str> = catalogue
        .iter()
        .flat_map(|c| c.types.iter().map(String::as_str))
        .collect();
    let tokens = words(&q);
    for token in &tokens {
        if used.contains(token) || is_stop(token) {
            continue;
        }
        if let Some(t) = catalogue_type(token, &types) {
            if !out.types.iter().any(|x| x == t) {
                out.types.push(t.to_string());
            }
            used.insert(token.clone());
        } else if let Some(stat) = lookup(&SUPERLATIVES, token) {
            out.sort_by = Some(stat.to_string());
            used.insert(token.clone());
        } else if let Some(stat) = lookup(&ADJECTIVES, token) {
            out.min_stats.insert(stat.to_string(), HIGH);
            used.insert(token.clone());
        } else if moves.contains(token.as_str()) {
            out.r#move = Some(token.clone());
            used.extend(words(token));
        } else if abilities.contains(token.as_str()) {
            out.ability = Some(token.clone());
            used.extend(words(token));
        }
    }

    for token in &tokens {
        if used.contains(token) || is_stop(token) || token.chars().count() < 4 {
            continue;
        }
        let limit = if token.chars().count() < 6 { 1 } else { 2 };
        if let Some(found) = closest(token, &names, limit) {
            let is_evolution = out.evolves_from.as_ref() == Some(&found)
                || out.evolves_into.as_ref() == Some(&found);
            if !out.names.contains(&found) && !is_evolution {
                out.names.push(found);
                used.insert(token.clone());
            }
        }
    }

    out.text = tokens
        .iter()
        .filter(|t| !used.contains(*t) && !is_stop(t))
        .cloned()
        .collect::<Vec<_>>()
        .join(" ");
    out
}

#[cfg(test)]
mod tests {
    use super::parse;
    use crate::corpus;

    /// Python's parse gives the same names for these (checked with query.py).
    #[test]
    fn short_words_forgive_one_edit_longer_words_two() {
        let catalogue = corpus::load(&corpus::default_path()).unwrap();
        let names = |q: &str| parse(q, &catalogue).names;
        assert!(
            names("riple").is_empty(),
            "5 letters, 2 edits from ripplet: too far"
        );
        assert_eq!(names("ripple"), ["ripplet"]);
        assert_eq!(names("riplet"), ["ripplet"]);
        assert_eq!(names("embrmoth"), ["embermoth"]);
    }
}
