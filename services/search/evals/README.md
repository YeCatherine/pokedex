# Evals

What is here, and how to read and rerun the provider report.

| File                   | What it is                                                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `queries.jsonl`        | 142 search questions in ten kinds, with answers computed from the corpus by `scripts/build-evals.cjs` (not by the service, so it cannot grade itself) |
| `thresholds.json`      | The gate: recall@5 and MRR minimums for retrieval                                                                                                     |
| `visual_*.jsonl`       | Queries for "Describe it" (`python -m pokedex_search.describe_eval`)                                                                                  |
| `golden/top10.json`    | Python's top 10 per question; the Rust port must match it                                                                                             |
| `report.py`            | The provider report: every suite, every provider on this machine, one table                                                                           |
| `results/providers.md` | The last report run on a developer machine                                                                                                            |

## The provider report

```sh
cd services/search
uv run python evals/report.py --offline                    # hashing + facts writer: no model, seconds
ollama serve &                                             # for the local rows
ollama pull all-minilm && ollama pull nomic-embed-text && ollama pull qwen3:1.7b
uv run python evals/report.py --rerank ollama:qwen3:1.7b   # every provider that answers here
```

It reuses the existing suites rather than grading anything itself:

- **Retrieval**: `pokedex_search.evals.score` over `queries.jsonl`, once per embedder
  (`hashing`, `ollama:all-minilm`, `ollama:nomic-embed-text`,
  `transformersjs:Xenova/all-MiniLM-L6-v2`, `llamacpp:nomic-embed-text`), and again with the
  routed re-ranker when `--rerank` is given. Choose others with `--embedders`.
- **Answers**: the smart-search answer writers in `pokedex_search.answer` over the same
  questions: the facts writer (no model) and `ollama:qwen3:1.7b`. Choose others with `--writers`.
- **Hosted**: `anthropic:claude-opus-5-5` is listed with its list price and marked
  `not run: paid`. The report never calls it.

A provider whose server is not running gets a `not run: <reason>` row, not an error. The
report writes `results/providers.md` (or `--out`), JSON with `--json`, and exits 1 when a
retrieval row that ran falls below `thresholds.json` (`pokedex_search.evals.gate`, the same
check as `python -m pokedex_search.evals`).

### Reading the table

| Column                    | Meaning                                                                                                                                                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| recall@5, MRR             | Retrieval quality from `evals.score`: the share of relevant creatures in the top 5, and the mean of 1 / rank of the first relevant one                                                                                                               |
| grounded                  | Share of answers that pass `answer.grounded` (citations are hits, no other creature named, every number in the cited facts). For a model writer, the share whose own answer was used; for the facts writer, its sentences put through the same check |
| fell back to facts        | Share of questions where the model's answer was replaced by the facts answer (failed the check, timed out or the server failed). Not applicable to the facts writer, which is the fallback                                                           |
| cites relevant            | Share of answers that cite at least one creature the eval marks relevant                                                                                                                                                                             |
| p50 / p95 / p99 ms        | Nearest-rank percentiles, one query at a time after a warm-up. Retrieval: embedding the question + search (+ re-ranking). Answers: writing the answer from the hits (search not included)                                                            |
| memory MB                 | What the serving process holds once the run is over: Ollama's `/api/ps` size, or the RSS of the process on the provider's port; "in-process" for the built-in embedder and the facts writer                                                          |
| tokens in / out per query | Model tokens divided by all 142 questions. The re-ranker only runs on questions the decision model routes to it (14 of 142), so its per-query mean is low while its p95 latency is high                                                              |
| cost per query            | Local models and the facts writer are $0 (hardware and electricity not counted). A hosted row shows the list price instead, because it is not run                                                                                                    |

The header records the machine and its load average at the start and the end. Above a
1-minute load of 40, latency is marked as measured on a busy machine; compare quality
columns across runs, and latency only between runs at similar load.

### Last run on this machine

From `results/providers.md` (2026-12-22, arm64 Darwin 27.2.0, one run; load average 9 at the
start and 22 at the end):

- Real embedders lift retrieval a little over the built-in `hashing` embedder: recall@5 0.968
  (hashing), 0.975 (Transformers.js `all-MiniLM-L6-v2`, q8, 149 MB, p50 2.08 ms), 0.976
  (`all-minilm`), 0.980 (`nomic-embed-text`). The re-ranker on top of `nomic-embed-text` gives
  0.983 recall@5 and 0.987 MRR, at a p99 of about 650 ms.
- `qwen3:1.7b` writing answers: 93.0% of its answers passed the grounding check, so 7.0%
  (10 of 142) fell back to the facts answer; p50 574.49 ms, p99 2093.67 ms; 347.1 tokens in and
  61.9 out per question; $0.
- The table now has p99 and memory (Ollama's `/api/ps` size, or the serving process's RSS).
- Not run this time: llama.cpp (not installed here) and the hosted model (paid).

## CI

`.github/workflows/evals.yml` runs by hand only (Actions tab, "Run workflow"). It runs the
report's tests and `report.py --offline`, writes the table to the job summary, uploads it as
the `provider-report` artifact, and fails when the gate fails. CI has no local model, so the
model rows come from runs on a developer machine.
