# Pokédex search service

A small Python service that answers questions about the catalogue, typed or
spoken the way people talk: `fast water creatures`, `what does ripplet
evolve into`, `glimerfin`, `a move that strikes from the shadows`.

## How it works

1. **Parse** (`query.py`): the question becomes a typed filter
   (`ParsedQuery`: types, move, ability, minimum stats, sort, evolution).
   Everyday words map to the catalogue's types (`fire` → `ember`,
   `ghost` → `shade`); creature names are matched with spelling forgiven.
2. **Filter**: only creatures matching every structured field remain.
3. **Retrieve twice**: BM25 over names, types, abilities, moves and their
   effects, and vector similarity from an `Embedder`. The default embedder
   hashes words and character trigrams (no model download, deterministic);
   a model-backed embedder implements the same interface.
4. **Fuse and re-rank**: reciprocal rank fusion of both lists, plus a bonus
   for names; superlatives (`fastest`) sort by the stat. Every hit says why
   it matched, and every stage is timed and traced.

The corpus (`data/creatures.json`) is exported from the app's original
fixture creatures by `scripts/export-corpus.cjs`.

## Run

```bash
cd services/search
uv sync
uv run uvicorn pokedex_search.app:app --port 5310
curl -s localhost:5310/search -H 'content-type: application/json' -d '{"q":"fast water creatures"}'
```

## Evals

`evals/queries.jsonl` holds 142 questions in ten kinds (names, typos,
types in everyday words, two types, moves, effects, paraphrased effects,
evolution, superlatives, a type plus a quality). Their answers are computed
by `scripts/build-evals.cjs` in JavaScript from the corpus, not by the
service, so it cannot grade itself.

```bash
uv run python -m pokedex_search.evals          # exit 1 below evals/thresholds.json
uv run python -m pokedex_search.evals --ablate # what each part adds
```

Measured on this machine (2026-12-18):

| Configuration | recall@5 | MRR |
|---|---|---|
| full | 0.968 | 0.970 |
| no parser | 0.936 | 0.865 |
| vector only | 0.921 | 0.821 |
| lexical only | 0.718 | 0.667 |

The gate is recall@5 ≥ 0.95 and MRR ≥ 0.95; `tests/test_evals.py` proves
that the three weaker configurations fail it. **Weak spot:** paraphrased
effects that share no words with the catalogue (`a rainbow beam`) score
recall@5 0.51, because the default embedder only sees spelling, not
meaning. That is the case a model-backed embedder has to improve.

## Tracing

OpenTelemetry spans for the request and each stage (`search.parse`,
`search.filter`, `search.lexical`, `search.vector`, `search.fuse`).
An incoming W3C `traceparent` makes them part of the caller's trace, and
the response carries `trace_id`. Set `OTEL_EXPORTER_OTLP_ENDPOINT` to send
them to a collector.

## Checks

```bash
uv run ruff check . && uv run ruff format --check . && uv run pytest -q
```

CI: `.github/workflows/search.yml`, started by hand.
