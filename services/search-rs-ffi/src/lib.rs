//! The Pokédex search library (services/search-rs, `mobile` feature) for the
//! phone apps, exported through UniFFI. uniffi-bindgen-react-native turns these
//! exports into the TurboModule in mobile/modules/pokedex-search-native.
//!
//! - [`load`]: an index over a catalogue given as JSON (the shape of
//!   services/search/data/creatures.json).
//! - [`load_bundled`]: an index over the real catalogue (1,025 species,
//!   services/search/data/pokeapi-corpus.json), compiled into the library so
//!   search works with no network and no file access.
//! - [`Index::search`]: the hybrid search (filter, BM25, hashing vectors, RRF),
//!   the same answers as the Python reference.
//! - [`decide`]: the decision model's call on a question (intent, confidence,
//!   whether a model call is worth it).

use pokedex_search_rs::{corpus, decision::DecisionModel, search::Searcher};
use std::sync::{Arc, LazyLock};

uniffi::setup_scaffolding!();

static BUNDLED_CATALOGUE: &str = include_str!("../../search/data/pokeapi-corpus.json");
static DECISION_MODEL: &str = include_str!("../../search/data/decision-model.json");

static ROUTER: LazyLock<DecisionModel> = LazyLock::new(|| {
    DecisionModel::from_json(DECISION_MODEL).expect("bundled decision model is valid")
});

/// One match, the same fields as the search service's hits.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct Hit {
    /// 32 bits, so it is a number in JavaScript rather than a bigint.
    pub id: u32,
    pub name: String,
    pub score: f64,
    /// Why it matched ("name", "words match", ...), as the service reports it.
    pub why: Vec<String>,
}

/// The decision model's call on a question.
#[derive(Debug, Clone, PartialEq, uniffi::Record)]
pub struct Route {
    pub intent: String,
    pub confidence: f64,
    pub needs_llm: bool,
}

#[derive(Debug, PartialEq, uniffi::Error)]
pub enum SearchError {
    /// The catalogue JSON could not be read.
    Catalogue { message: String },
}

impl std::fmt::Display for SearchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SearchError::Catalogue { message } => write!(f, "catalogue: {message}"),
        }
    }
}

impl std::error::Error for SearchError {}

/// A search index, built once and shared across calls (thread-safe, read-only).
#[derive(uniffi::Object)]
pub struct Index {
    searcher: Searcher,
}

#[uniffi::export]
impl Index {
    /// The best `k` matches for a question or a name, best first.
    pub fn search(&self, query: String, k: u32) -> Vec<Hit> {
        self.searcher
            .search(&query, k as usize)
            .hits
            .into_iter()
            .map(|h| Hit {
                // load() refused a catalogue where this would not fit.
                id: h.id as u32,
                name: h.name,
                score: h.score,
                why: h.why,
            })
            .collect()
    }

    /// How many species the index holds.
    pub fn size(&self) -> u32 {
        self.searcher.catalogue.len() as u32
    }
}

/// An index over a catalogue given as JSON.
#[uniffi::export]
pub fn load(corpus_json: String) -> Result<Arc<Index>, SearchError> {
    let catalogue =
        corpus::parse(&corpus_json).map_err(|message| SearchError::Catalogue { message })?;
    if let Some(c) = catalogue.iter().find(|c| u32::try_from(c.id).is_err()) {
        return Err(SearchError::Catalogue {
            message: format!("{}: id {} is out of range", c.name, c.id),
        });
    }
    Ok(Arc::new(Index {
        searcher: Searcher::new(catalogue),
    }))
}

/// An index over the real catalogue compiled into the library.
#[uniffi::export]
pub fn load_bundled() -> Arc<Index> {
    load(BUNDLED_CATALOGUE.to_string()).expect("bundled catalogue is valid")
}

/// The decision model's call on a question.
#[uniffi::export]
pub fn decide(question: String) -> Route {
    let d = ROUTER.decide(&question);
    Route {
        intent: d.intent,
        confidence: d.confidence,
        needs_llm: d.needs_llm,
    }
}
