//! Hybrid search: structured filter, BM25 and hashing-vector retrieval, fused with
//! reciprocal rank fusion (port of search.py without the model gateway).

use crate::bm25::Bm25;
use crate::corpus::Creature;
use crate::embed::{cosine, embed};
use crate::query::{ParsedQuery, parse};
use crate::text::{edit_distance, terms};
use serde::Serialize;
use std::collections::BTreeMap;
use std::time::Instant;

/// Runs one search stage inside a child span of the current trace.
#[cfg(feature = "otel")]
fn stage<T>(name: &'static str, f: impl FnOnce() -> T) -> T {
    use opentelemetry::trace::Tracer;
    opentelemetry::global::tracer("pokedex-search-rs").in_span(name, |_| f())
}

#[cfg(not(feature = "otel"))]
fn stage<T>(_name: &'static str, f: impl FnOnce() -> T) -> T {
    f()
}

/// Adds an attribute to the current stage's span.
#[cfg(feature = "otel")]
fn annotate(key: &'static str, value: impl Into<opentelemetry::Value>) {
    use opentelemetry::trace::TraceContextExt;
    opentelemetry::Context::current()
        .span()
        .set_attribute(opentelemetry::KeyValue::new(key, value));
}

#[cfg(not(feature = "otel"))]
fn annotate<V>(_key: &'static str, _value: V) {}

/// Reciprocal rank fusion constant (Cormack et al., 2009).
const RRF_K: f64 = 60.0;

#[derive(Debug, Serialize)]
pub struct Hit {
    pub id: i64,
    pub name: String,
    pub score: f64,
    pub why: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct SearchResult {
    pub query: String,
    pub parsed: ParsedQuery,
    pub hits: Vec<Hit>,
    pub timings_ms: BTreeMap<&'static str, f64>,
    /// No decision model or re-ranker in this port: always null.
    pub route: Option<String>,
    pub llm: Option<()>,
}

pub struct Searcher {
    pub catalogue: Vec<Creature>,
    bm25: Bm25,
    vectors: Vec<Vec<f64>>,
}

fn matches(c: &Creature, p: &ParsedQuery) -> bool {
    if !p.types.iter().all(|t| c.types.contains(t)) {
        return false;
    }
    if let Some(m) = &p.r#move
        && !c.moves.iter().any(|x| &x.name == m)
    {
        return false;
    }
    if let Some(a) = &p.ability
        && !c.abilities.contains(a)
    {
        return false;
    }
    if p.min_stats.iter().any(|(s, v)| c.stat(s) < *v) {
        return false;
    }
    if p.evolves_from.is_some() && c.evolves_from != p.evolves_from {
        return false;
    }
    if let Some(into) = &p.evolves_into
        && !c.evolves_to.contains(into)
    {
        return false;
    }
    !(p.evolves_with_item && c.evolution_item().is_none())
}

/// Sorts indices by a key, highest first, keeping the input order on ties (like Python's sorted).
fn by_score_desc(mut idx: Vec<usize>, key: impl Fn(usize) -> f64) -> Vec<usize> {
    idx.sort_by(|a, b| key(*b).partial_cmp(&key(*a)).unwrap());
    idx
}

impl Searcher {
    pub fn new(catalogue: Vec<Creature>) -> Self {
        let texts: Vec<String> = catalogue.iter().map(Creature::text).collect();
        let bm25 = Bm25::new(&texts.iter().map(|t| terms(t)).collect::<Vec<_>>());
        let vectors = texts.iter().map(|t| embed(t)).collect();
        Self {
            catalogue,
            bm25,
            vectors,
        }
    }

    pub fn search(&self, query: &str, k: usize) -> SearchResult {
        let mut timings = BTreeMap::new();
        let mut clock = Instant::now();
        let mut lap = |name: &'static str, timings: &mut BTreeMap<&'static str, f64>| {
            let ms = clock.elapsed().as_secs_f64() * 1000.0;
            timings.insert(name, (ms * 1000.0).round() / 1000.0);
            clock = Instant::now();
        };

        let parsed = stage("search.parse", || {
            let parsed = parse(query, &self.catalogue);
            annotate("search.structured", parsed.structured());
            parsed
        });
        lap("parse", &mut timings);
        let pool: Vec<usize> = stage("search.filter", || {
            (0..self.catalogue.len())
                .filter(|i| matches(&self.catalogue[*i], &parsed))
                .collect()
        });
        lap("filter", &mut timings);

        let joined = std::iter::once(parsed.text.as_str())
            .chain(parsed.names.iter().map(String::as_str))
            .collect::<Vec<_>>()
            .join(" ");
        let text = if joined.trim().is_empty() {
            query.to_string()
        } else {
            joined.trim().to_string()
        };
        let mut scores = vec![0.0f64; self.catalogue.len()];
        let mut why: Vec<Vec<String>> = vec![Vec::new(); self.catalogue.len()];
        if parsed.structured() {
            for &i in &pool {
                why[i].push("matches the filter".into());
            }
        }
        let query_terms = terms(&text);
        let mut rankings: Vec<Vec<usize>> = Vec::new();
        if !query_terms.is_empty() {
            stage("search.lexical", || {
                let lexical = self.bm25.scores(&query_terms);
                let ranked = by_score_desc(
                    pool.iter().copied().filter(|i| lexical[*i] > 0.0).collect(),
                    |i| lexical[i],
                );
                for &i in ranked.iter().take(3) {
                    why[i].push("words match".into());
                }
                rankings.push(ranked);
            });
            lap("lexical", &mut timings);

            stage("search.vector", || {
                annotate("search.embedder", "hashing-trigram-512");
                let q = embed(&text);
                let similarity: Vec<f64> = self.vectors.iter().map(|v| cosine(&q, v)).collect();
                let ranked = by_score_desc(
                    pool.iter()
                        .copied()
                        .filter(|i| similarity[*i] > 0.05)
                        .collect(),
                    |i| similarity[i],
                );
                for &i in ranked.iter().take(3) {
                    why[i].push("similar wording".into());
                }
                rankings.push(ranked);
            });
            lap("vector", &mut timings);
        }

        let order = stage("search.fuse", || {
            for ranked in &rankings {
                for (rank, &i) in ranked.iter().enumerate() {
                    scores[i] += 1.0 / (RRF_K + rank as f64 + 1.0);
                }
            }
            for name in &parsed.names {
                for &i in &pool {
                    if &self.catalogue[i].name == name {
                        scores[i] += 1.0;
                        why[i].push("name".into());
                    }
                }
            }
            for token in terms(query) {
                for &i in &pool {
                    let d = edit_distance(&token, &self.catalogue[i].name, 2);
                    if d > 0 && d <= 2 && token.chars().count() >= 5 {
                        scores[i] += 0.5 / d as f64;
                        why[i].push("name, spelled differently".into());
                    }
                }
            }
            let mut order = pool.clone();
            order.sort_by(|a, b| {
                scores[*b]
                    .partial_cmp(&scores[*a])
                    .unwrap()
                    .then(self.catalogue[*a].id.cmp(&self.catalogue[*b].id))
            });
            if let Some(stat) = &parsed.sort_by {
                order = by_score_desc(pool.clone(), |i| self.catalogue[i].stat(stat) as f64);
                if let Some(&first) = order.first() {
                    why[first].push(format!("highest {stat}"));
                }
            } else if !parsed.structured() {
                order.retain(|i| scores[*i] > 0.0);
            }
            order
        });
        lap("fuse", &mut timings);

        let hits = order
            .iter()
            .take(k)
            .map(|&i| Hit {
                id: self.catalogue[i].id,
                name: self.catalogue[i].name.clone(),
                score: (scores[i] * 10_000.0).round() / 10_000.0,
                why: why[i].clone(),
            })
            .collect();
        SearchResult {
            query: query.to_string(),
            parsed,
            hits,
            timings_ms: timings,
            route: None,
            llm: None,
        }
    }
}
