//! Hybrid search: structured filter, BM25 and hashing-vector retrieval, fused with
//! reciprocal rank fusion, then optionally routed by the decision model to a
//! re-ranker (port of search.py; the re-ranker's transport is the caller's).

use crate::bm25::Bm25;
use crate::corpus::Creature;
use crate::decision::DecisionModel;
use crate::embed::{cosine, embed};
use crate::query::{ParsedQuery, parse};
use crate::rerank::{Candidate, LlmCall, Reranker};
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
    /// The decision model's intent, when the search was routed.
    pub route: Option<String>,
    /// The re-rank call, when the route asked for one and a re-ranker was given.
    pub llm: Option<LlmCall>,
}

/// How many of the best matches a re-ranker orders (Python's `rerank_top`).
pub const RERANK_TOP: usize = 8;

/// A search up to its fused order, before it is cut to k.
struct Ranked {
    parsed: ParsedQuery,
    order: Vec<usize>,
    scores: Vec<f64>,
    why: Vec<Vec<String>>,
    timings: BTreeMap<&'static str, f64>,
}

fn millis(since: Instant) -> f64 {
    (since.elapsed().as_secs_f64() * 1_000_000.0).round() / 1000.0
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
        self.finish(query, self.rank(query), k, None, None)
    }

    /// The Python service's search with a decision model and, optionally, a re-ranker:
    /// questions the model routes to an LLM (describe) have their best
    /// [`RERANK_TOP`] matches re-ordered, unless the question sorts by a stat or
    /// has fewer than two matches. A failed re-rank keeps the retrieval order and
    /// reports the error in `llm`.
    pub fn search_routed(
        &self,
        query: &str,
        k: usize,
        router: &DecisionModel,
        reranker: Option<&dyn Reranker>,
    ) -> SearchResult {
        let mut ranked = self.rank(query);
        let clock = Instant::now();
        let decision = router.decide(query);
        ranked.timings.insert("decide", millis(clock));
        let mut llm = None;
        if let Some(reranker) = reranker
            && decision.needs_llm
            && ranked.parsed.sort_by.is_none()
            && ranked.order.len() > 1
        {
            let clock = Instant::now();
            llm = Some(self.rerank(query, &mut ranked, reranker));
            ranked.timings.insert("rerank", millis(clock));
        }
        self.finish(query, ranked, k, Some(decision.intent), llm)
    }

    fn rerank(&self, query: &str, ranked: &mut Ranked, reranker: &dyn Reranker) -> LlmCall {
        let top: Vec<usize> = ranked.order.iter().copied().take(RERANK_TOP).collect();
        let candidates: Vec<Candidate> = top
            .iter()
            .map(|&i| Candidate {
                name: self.catalogue[i].name.clone(),
                text: self.catalogue[i].text(),
            })
            .collect();
        let mut call = LlmCall {
            provider: reranker.provider().to_string(),
            model: reranker.model().to_string(),
            input_tokens: 0,
            output_tokens: 0,
            cost_usd: None,
            latency_ms: 0.0,
            error: None,
        };
        let result = match reranker.rerank(query, &candidates) {
            Ok(result) => result,
            Err(e) => {
                call.error = Some(e.kind.to_string());
                return call;
            }
        };
        let mut reordered: Vec<usize> = Vec::with_capacity(ranked.order.len());
        for name in &result.order {
            if let Some(&i) = top.iter().find(|&&i| &self.catalogue[i].name == name)
                && !reordered.contains(&i)
            {
                reordered.push(i);
            }
        }
        // A re-ranker that drops or invents names still keeps every candidate once.
        let missing: Vec<usize> = top
            .iter()
            .copied()
            .filter(|i| !reordered.contains(i))
            .collect();
        reordered.extend(missing);
        reordered.extend_from_slice(&ranked.order[top.len()..]);
        ranked.why[reordered[0]].push(format!("ranked first by {}", reranker.model()));
        ranked.order = reordered;
        LlmCall {
            model: result.model,
            input_tokens: result.input_tokens,
            output_tokens: result.output_tokens,
            cost_usd: result.cost_usd,
            latency_ms: result.latency_ms,
            ..call
        }
    }

    fn finish(
        &self,
        query: &str,
        ranked: Ranked,
        k: usize,
        route: Option<String>,
        llm: Option<LlmCall>,
    ) -> SearchResult {
        let Ranked {
            parsed,
            order,
            scores,
            why,
            timings,
        } = ranked;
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
            route,
            llm,
        }
    }

    fn rank(&self, query: &str) -> Ranked {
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
        Ranked {
            parsed,
            order,
            scores,
            why,
            timings,
        }
    }
}
