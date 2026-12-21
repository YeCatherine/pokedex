# Architecture decision records

Short records of decisions taken in the code: context, options, decision,
trade-offs, consequences, and the files that implement each one. Numbers
quoted here come from the recorded eval and benchmark results linked in each
record.

| #                                                          | Decision                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| [0001](0001-python-reference-rust-parity.md)               | Python is the search service of record; Rust is a parity-tested port    |
| [0002](0002-sse-streaming-through-the-gateway.md)          | Stream answers as server-sent events, relayed by the API gateway        |
| [0003](0003-grounding-check-and-facts-fallback.md)         | Check every model answer against the facts; fall back to a facts answer |
| [0004](0004-local-models-via-openai-compatible-gateway.md) | Local models behind one OpenAI-compatible model gateway                 |
| [0005](0005-decision-model-routing.md)                     | A small decision model decides when a question needs an LLM             |
| [0006](0006-design-system-as-vendored-tarball.md)          | The Forma design system ships as a vendored, checksummed tarball        |
| [0007](0007-one-graphql-gateway.md)                        | One gateway (pokedex-api) in front of every backend                     |
| [0008](0008-offline-fixtures-for-tests.md)                 | Every test runs on offline fixtures                                     |
| [0009](0009-own-catalogue-column-mapping.md)               | Bring your own catalogue through an inferred, editable column mapping   |
| [0010](0010-agent-mode-bounded-tool-loop.md)               | Agent mode is a bounded tool loop with a rules planner by default       |
| [0011](0011-catalogues-per-client.md)                      | Catalogues and rate limits per client, without accounts                 |

Older records, still valid:

- [Deterministic spawns for Drops nearby](../architecture/adr-drops-deterministic-spawns.md)
- [Earlier decisions: Vite, PWA upgrades, Compare remote, one collection](../architecture/decisions.md)
- [Compare as a remote](../architecture/compare-remote.md) and [build comparison](../architecture/build-comparison.md)
- [Packages audit: why packages/pokedex is the canonical app](../architecture/packages-audit.md)
