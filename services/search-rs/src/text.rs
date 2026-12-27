//! Tokenising, everyday words for the catalogue's types, and fuzzy name matching
//! (port of pokedex_search/text.py; behaviour must match it exactly).

use regex::Regex;
use std::collections::HashSet;
use std::sync::LazyLock;

pub const TYPES: [&str; 9] = [
    "forest", "earth", "ember", "air", "water", "cloud", "crystal", "spark", "shade",
];

const TYPE_WORD_PAIRS: [(&str, &str); 41] = [
    ("fire", "ember"),
    ("flame", "ember"),
    ("flames", "ember"),
    ("burning", "ember"),
    ("hot", "ember"),
    ("grass", "forest"),
    ("plant", "forest"),
    ("plants", "forest"),
    ("leafy", "forest"),
    ("woods", "forest"),
    ("ground", "earth"),
    ("rock", "earth"),
    ("rocky", "earth"),
    ("stone", "earth"),
    ("flying", "air"),
    ("wind", "air"),
    ("windy", "air"),
    ("bird", "air"),
    ("birds", "air"),
    ("wings", "air"),
    ("sea", "water"),
    ("ocean", "water"),
    ("aquatic", "water"),
    ("swimming", "water"),
    ("fog", "cloud"),
    ("mist", "cloud"),
    ("misty", "cloud"),
    ("sky", "cloud"),
    ("ice", "crystal"),
    ("icy", "crystal"),
    ("frozen", "crystal"),
    ("gem", "crystal"),
    ("electric", "spark"),
    ("electricity", "spark"),
    ("lightning", "spark"),
    ("thunder", "spark"),
    ("ghost", "shade"),
    ("dark", "shade"),
    ("shadow", "shade"),
    ("shadows", "shade"),
    ("night", "shade"),
];

/// Everyday words for PokeAPI's own types, used when the catalogue is the real one.
const REAL_TYPE_WORD_PAIRS: [(&str, &str); 32] = [
    ("flame", "fire"),
    ("flames", "fire"),
    ("burning", "fire"),
    ("hot", "fire"),
    ("plant", "grass"),
    ("plants", "grass"),
    ("leafy", "grass"),
    ("woods", "grass"),
    ("rocky", "rock"),
    ("stone", "rock"),
    ("bird", "flying"),
    ("birds", "flying"),
    ("wings", "flying"),
    ("wind", "flying"),
    ("sea", "water"),
    ("ocean", "water"),
    ("aquatic", "water"),
    ("swimming", "water"),
    ("icy", "ice"),
    ("frozen", "ice"),
    ("electricity", "electric"),
    ("lightning", "electric"),
    ("thunder", "electric"),
    ("shadow", "ghost"),
    ("shadows", "ghost"),
    ("night", "dark"),
    ("metal", "steel"),
    ("poisonous", "poison"),
    ("toxic", "poison"),
    ("bug", "bug"),
    ("insect", "bug"),
    ("insects", "bug"),
];

pub const STOP: [&str; 43] = [
    "a",
    "an",
    "the",
    "and",
    "or",
    "of",
    "with",
    "that",
    "which",
    "who",
    "what",
    "is",
    "are",
    "do",
    "does",
    "can",
    "i",
    "me",
    "show",
    "find",
    "list",
    "all",
    "any",
    "some",
    "creature",
    "creatures",
    "pokemon",
    "type",
    "types",
    "one",
    "ones",
    "in",
    "to",
    "for",
    "it",
    "its",
    "by",
    // How people describe a look ("mouse-like", "looks like a rock").
    "like",
    "looks",
    "looking",
    "similar",
    "resembles",
    "resembling",
];

static WORD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[a-z0-9]+(?:-[a-z0-9]+)*").unwrap());

/// The catalogue type an everyday word stands for, if any.
pub fn type_word(word: &str) -> Option<&'static str> {
    if let Some(t) = TYPES.iter().find(|t| **t == word) {
        return Some(t);
    }
    TYPE_WORD_PAIRS
        .iter()
        .find(|(w, _)| *w == word)
        .map(|(_, t)| *t)
}

/// The catalogue type an everyday word means, or None. A word that is one of the
/// catalogue's types means itself; otherwise its fixture synonym or its PokeAPI
/// synonym, whichever the catalogue has ("fire" is the fixtures' ember and PokeAPI's fire).
pub fn catalogue_type<'a>(word: &str, types: &HashSet<&'a str>) -> Option<&'a str> {
    let real = REAL_TYPE_WORD_PAIRS
        .iter()
        .find(|(w, _)| *w == word)
        .map(|(_, t)| *t);
    [Some(word), type_word(word), real]
        .into_iter()
        .flatten()
        .find_map(|t| types.get(t).copied())
}

pub fn is_stop(word: &str) -> bool {
    STOP.contains(&word)
}

/// Lower-case words; a hyphenated word also yields its parts.
pub fn words(text: &str) -> Vec<String> {
    let lower = text.to_lowercase();
    let mut out = Vec::new();
    for m in WORD.find_iter(&lower) {
        let word = m.as_str();
        out.push(word.to_string());
        if word.contains('-') {
            out.extend(word.split('-').map(str::to_string));
        }
    }
    out
}

/// Index terms: words minus stop words, with everyday type words mapped to the catalogue's types.
pub fn terms(text: &str) -> Vec<String> {
    words(text)
        .into_iter()
        // "snake-like" keeps its part "snake"; the compound would share "-like"
        // letters with every other "x-like" description.
        .filter(|w| !is_stop(w) && !w.ends_with("-like"))
        .map(|w| type_word(&w).map(str::to_string).unwrap_or(w))
        .collect()
}

/// Levenshtein distance, cut off above `limit`.
pub fn edit_distance(a: &str, b: &str, limit: usize) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    if a.len().abs_diff(b.len()) > limit {
        return limit + 1;
    }
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut current = Vec::with_capacity(b.len() + 1);
        current.push(i + 1);
        for (j, cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            current.push(
                (previous[j + 1] + 1)
                    .min(current[j] + 1)
                    .min(previous[j] + cost),
            );
        }
        if *current.iter().min().unwrap() > limit {
            return limit + 1;
        }
        previous = current;
    }
    previous[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comparison_words_are_not_terms() {
        assert_eq!(
            terms("lightning mouse-like creature"),
            vec!["spark", "mouse"]
        );
        assert_eq!(terms("looks like a rock"), vec!["earth"]);
    }

    #[test]
    fn words_split_hyphens_and_terms_map_types() {
        assert_eq!(
            words("Leaf-Pounce, fire!"),
            ["leaf-pounce", "leaf", "pounce", "fire"]
        );
        assert_eq!(terms("show me the fire creatures"), ["ember"]);
    }

    #[test]
    fn edit_distance_is_cut_off_above_the_limit() {
        assert_eq!(edit_distance("fenrlynx", "fernlynx", 2), 2);
        assert_eq!(edit_distance("ripplet", "ripplet", 2), 0);
        assert_eq!(edit_distance("ab", "abcdef", 2), 3);
    }
}
