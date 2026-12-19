# In-browser model (Describe page), measured in a real browser

2026-12-19, Chromium 160.0.8195.19, headless, this Mac, WebAssembly backend. Model all-MiniLM-L6-v2 (q8). Fusion weight of meaning: 0.5.

| Measure | Value |
| --- | --- |
| First install: download + load + embed 1025 descriptions | 18.5 s |
| Reload (model + embeddings from cache) | 0.8 s |
| Offline reload, then a query | 1.0 s, top hit pikachu |
| Query, submit to merged results rendered (p50 / p95 / max, n=20) | 63 / 78 / 78 ms |
| Page JS heap after queries (worker not included) | 51 MB |
| Real-catalogue recall@5, word match only | 90% |
| Real-catalogue recall@5, word + meaning | 90% |

The real index holds structured fields only (colour, shape, habitat, genus, size; no flavour text).
Quality set: 20 questions with the species a person would accept (see scripts/measure-browser-model.mjs). Small set, one run.
