# Rust search against JavaScript search, in the app

Written by `node scripts/bench-search.mjs`. Do not edit by hand.

- Where: iPhone 17 Pro simulator, iOS 26.4, on Apple M1, 8 cores, 16 GB. **A simulator runs on the Mac's processor: these are not phone numbers.**
- Build: release, Hermes; 2026-12-27; load average 13.91 / 15.52 / 15.75 (1 / 5 / 15 min), other work running.
- Work: 26 questions × 20 rounds over 1025 species, top 10, after a warm-up.

| Search | Index ready, ms | p50, ms | p95, ms |
| --- | --- | --- | --- |
| Rust (TurboModule) | 246.94 | 1.98 | 2.84 |
| JavaScript (`exploreSearch`) | 16.006 | 0.241 | 0.876 |

The two do different work. The Rust search is the service's hybrid ranking
(filter, BM25, hashing vectors, fusion) over full catalogue entries; the
JavaScript search reads facets and words over the smaller visual index, and is
the fallback. The Rust times include the crossing from JavaScript and back.

Same top 10 as the Python service, in the app: 26 of 26 questions
over the real species, 142 of 142 over the offline fixtures.
