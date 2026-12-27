//! The `mobile` build (the phone apps link the library through search-rs-ffi):
//! no HTTP server and no OpenTelemetry, and search still gives the eval answers.
#![cfg(feature = "mobile")]

use pokedex_search_rs::{corpus, search::Searcher};

#[test]
fn mobile_builds_without_the_server_or_otel() {
    const {
        assert!(
            !cfg!(feature = "server"),
            "mobile must not pull in the HTTP server"
        );
        assert!(
            !cfg!(feature = "otel"),
            "mobile must not pull in OpenTelemetry"
        );
    }
    let searcher =
        Searcher::new(corpus::parse(include_str!("../../search/data/creatures.json")).unwrap());
    let names: Vec<String> = searcher
        .search("Fernlynx", 1)
        .hits
        .into_iter()
        .map(|h| h.name)
        .collect();
    assert_eq!(names, ["fernlynx"]);
}
