//! Drops nearby: creatures from the catalogue appear in small map cells for a
//! limited time. Spawns are a pure function of (seed, cell, 15-minute window),
//! so no spawn table exists and every instance gives the same answer. Catch
//! rules run on the server. Coordinates are used for the request only.

pub mod catalogue;
pub mod geo;
pub mod obs;
#[cfg(feature = "server")]
pub mod otel;
pub mod rules;
pub mod spawn;
#[cfg(feature = "server")]
pub mod store;
pub mod trace;
