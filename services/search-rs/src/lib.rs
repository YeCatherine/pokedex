//! Rust port of the Pokédex search service's retrieval path (parser, filter, BM25,
//! hashing vectors, RRF fusion), built to compare with the Python service on the
//! same evals, and of the decision model that says when a question is worth a
//! model call (it runs weights Python trains). Other embedders and the model
//! clients stay in Python.

#[cfg(all(feature = "mobile", any(feature = "server", feature = "otel")))]
compile_error!(
    "the `mobile` feature is built without `server` and `otel`: use --no-default-features --features mobile"
);

pub mod bm25;
pub mod corpus;
pub mod decision;
pub mod embed;
pub mod query;
pub mod rerank;
pub mod search;
#[cfg(feature = "server")]
pub mod server;
pub mod text;
pub mod trace;
