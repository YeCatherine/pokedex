---
name: ai-search
description: Evaluate retrieval, ranking, visual matching and grounded answers.
---

# Ai search

Read services/search/README.md and inspect src/pokedex_search/search.py, answer.py and evals/ there. Reproduce the query with the fixed corpus before changing ranking. Include ambiguous queries, empty hits and answers lacking evidence. Keep expected results independent of the implementation.

Run `uv run --project services/search pytest services/search/tests` from the root. Compare relevant evaluation metrics with identical corpus, model and seed. For shared ranking changes inspect vs_rust.py and run the Rust parity checks. Report regressions by query and label any live-model checks separately.
