//! Rust port of the Pokédex search service's retrieval path (parser, filter, BM25,
//! hashing vectors, RRF fusion), built to compare with the Python service on the
//! same evals. The model gateway (other embedders, decision model, re-ranker)
//! stays in Python.

pub mod bm25;
pub mod corpus;
pub mod embed;
pub mod query;
pub mod search;
#[cfg(feature = "server")]
pub mod server;
pub mod text;
pub mod trace;
