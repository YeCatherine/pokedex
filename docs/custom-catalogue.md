# Bring your own catalogue

A customer uploads any CSV or JSON of items (products, places, documents;
not creatures) and the Pokédex pipeline works on it at once: hybrid search,
the natural-language Ask with filters where the columns allow, grounded
answers checked against that file, streaming, and evals.

The sample is an invented outdoor-gear shop:
`services/search/data/samples/outdoor-gear.csv` (60 rows, 11 columns;
brands, products and prices are made up) and
`outdoor-gear-with-errors.csv` (6 rows with a missing name, a
non-numeric weight and a duplicate id).

## How it works

```
browser (Your data, /data)
  -> pokedex-api   POST /catalogues, GET /catalogues/:id,
                   POST /catalogues/:id/search, POST /catalogues/:id/search/stream
  -> services/search  catalogues/ (load -> mapping -> index -> query -> answer)
```

1. **Read** (`catalogues/load.py`). CSV with a header row, or JSON (a list
   of objects, or an object holding one list). The format is sniffed when
   it is not given. Lists of scalars become comma-separated text; nested
   objects are refused per cell.
2. **Map** (`catalogues/mapping.py`). Every column gets one role:
   `id`, `name`, searchable `text`, `numeric` or `categorical`.
   Inference, in order:
   - **id**: a column named `id`, `sku`, `code`, `key`, `ref` or
     `*_id` whose values are at least 80% distinct (duplicates are then
     reported row by row). None: the row number is the id.
   - **name**: a column named `name`, `title`, `product`, `item`... or
     else the first non-numeric column that is at least 90% distinct and
     short (80 characters on average). None: a 422 asking for a mapping.
   - **numeric**: at least 80% of its non-empty values are plain numbers.
   - **categorical**: short values (32 characters on average) and few
     distinct ones (at most 30, and at most half the rows).
   - **text**: everything else.

   The inferred mapping is returned with the upload; the page lets the
   person change any column's role and sends the same file again with an
   explicit `mapping`, which replaces inference (unknown columns or a
   column in two roles: 422).

3. **Validate** each row against the mapping. Every problem is a row
   error with the row number (data rows, 1-based), the column, a message
   and what was done:

   | Problem                                             | Result                         |
   | --------------------------------------------------- | ------------------------------ |
   | name missing                                        | row left out                   |
   | id missing, or an id already used by an earlier row | row left out                   |
   | a value in a numeric column that is not a number    | row kept, value empty          |
   | a name used twice                                   | row kept, shown as `Name (id)` |
   | a cell over 2,000 characters                        | row kept, cut                  |
   | a CSV row with the wrong number of cells            | row left out                   |

4. **Index** (`catalogues/index.py`): one in-memory index per catalogue.
   The same retrieval as the creature search, reused, not copied: BM25
   (`bm25.py`), the configured embedder (`SEARCH_EMBEDDER`, hashing by
   default), reciprocal rank fusion (`search.reciprocal_rank_fusion`, now
   shared with `Searcher`) and the same `Options` switches the evals
   ablate. Vectors are stored as float32.
5. **Understand the question** (`catalogues/query.py`), data-driven,
   no model:
   - a category value in the question filters its column (`tents`,
     `4-season`, a brand), unless it follows `in`, `for`, `inside`...
     (`a lamp to hang inside the tent` is not a tent);
   - a yes/no column named in the question filters on yes
     (`waterproof jackets`), or no after `not`;
   - comparisons with a number filter a numeric column: `under 200`,
     `lighter than 0.5 kg`, `between 50 and 100 litres`, `over €300`,
     `4 stars or more`. The column comes from the unit (`kg`, `l`, `€`)
     or a word before (`weight under 2`), else the price column;
   - superlatives sort: `cheapest`, `lightest`, `biggest`,
     `highest rated`, `most expensive`, `highest <column>`;
   - an item name in the question gets a large bonus; a word the catalogue
     does not contain is matched to item names with up to one typo (two
     in words of 8+ letters). Words the catalogue does contain are never
     treated as typos (`night` is not `light`).

   Words the parser did not use rank the filtered rows.

6. **Answer** (`catalogues/answer.py`). The same code as the creature
   answers: `answer.GroundedAnswering` (facts answer, optional model
   answer, check, streaming) and `answer.grounded_in_facts`. Each hit
   becomes one line of facts from its row (`Tarnfell Hollow 1: category
tent; brand Tarnfell; ...; price_eur 189; weight_kg 1.1; ...`).
   Without a model the answer is built from those facts. With
   `SEARCH_ANSWER_LLM=ollama:qwen3:1.7b` the local model writes it, with
   structured output whose citations are an enum of the hit names. Before
   anyone sees a model answer it must pass the check: every citation is a
   hit, every item name in the text is cited or was in the question, and
   every number in the text is in the cited rows or the question. A
   failing answer is replaced by the facts answer (`answer_status:
ungrounded`).
7. **Stream**: `/catalogues/{id}/search/stream` sends the same events as
   `/search/stream`: `hits` at once, `delta` while the model writes,
   `final` with the checked answer. The API relays it with the same code
   as `/search/stream` (`SearchClient.relay`, `sendEvents`), so the
   timeouts, the abort when the browser leaves (the model stops) and the
   `traceparent` continuation are shared. Spans: `catalogue.create`,
   `catalogue.upload`, `catalogue.search`, `catalogue.parse`,
   `catalogue.filter`, `catalogue.lexical`, `catalogue.vector`,
   `catalogue.fuse` and `search.answer` with tokens and latency.

## Limits

| Limit                      | Value                                      | Where                                                                         |
| -------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------- |
| file size                  | 1,000,000 bytes (413 `too_large`)          | page (before sending), API (`CATALOGUE_MAX_BYTES`), service                   |
| request body for an upload | 2 × the file limit + 64 kB (JSON escaping) | API (`/catalogues` only; the rest keep 100 kB), service (from Content-Length) |
| rows                       | 5,000 (422 `too_many_rows`)                | service                                                                       |
| columns                    | 40                                         | service                                                                       |
| cell                       | 2,000 characters (cut, reported)           | service                                                                       |
| catalogues held            | 4 per client, 16 per process (see below)   | service memory; a dropped id answers 404 and the page asks for the file again |
| uploads                    | 10 a minute per client (429)               | API (`CATALOGUE_UPLOAD_LIMIT`, on top of `RATE_LIMIT`)                        |
| row errors listed          | first 50, `error_count` counts all         | service                                                                       |

Each catalogue belongs to the client that uploaded it
([ADR 0011](adr/0011-catalogues-per-client.md)): the API names the client
by a signed id (`X-Pokedex-Client`, else the client's address) and passes a
hash of it to the service, which answers 404 to every other client. A
client's fifth upload drops its own least recently used catalogue; when the
process holds 16, the oldest catalogue of the client holding the most goes.
The same client uploading the same name, file and mapping gets the same id
(a hash that includes the client), so it is not stored twice. Nothing is
written to disk.

## Measured results

All on this machine on 2026-12-20, from runs in this session.

**Retrieval evals** (`uv run python -m pokedex_search.catalogues.evals`):
34 questions in `services/search/evals/custom/outdoor-gear.jsonl`, in 10
kinds (names, typos, categories, category plus yes/no, category plus
season, brand, number ranges, superlatives, descriptions, paraphrases).
Filters and superlatives were labelled by a separate script over the CSV
rows, descriptions by hand; the service did not grade itself. Gate:
`evals/custom/thresholds.json`, enforced by
`tests/test_catalogue_evals.py`.

| Configuration            | recall@5 | MRR   |
| ------------------------ | -------- | ----- |
| full (gate: 0.90 / 0.90) | 1.000    | 0.985 |
| no parser                | 0.882    | 0.785 |
| lexical only             | 0.890    | 0.786 |
| vector only              | 0.840    | 0.710 |

The three weaker configurations fail the gate (tested). Facts answers:
34/34 pass the grounding check (gate: 1.0). Weak spot: paraphrases with
no shared words (`something to see with at night`) have MRR 0.750; the
default embedder sees spelling, not meaning.

**Local model answers** (`--llm ollama:qwen3:1.7b`, not streamed, first
call includes loading the model; load average 25.6 at the start and 46.4
at the end, so latency is pessimistic): 32 of 34 model answers passed the
check; the 2 others were replaced by the facts answer. Per answer p50
3,002 ms, p95 5,303 ms. Results:
`services/search/evals/custom/results/outdoor-gear-qwen3-1.7b.json`.

**Indexing and search** (hashing embedder, load average about 27):
the 60-row sample indexes in 7.2 ms (median of 5); a synthetic
5,000-row file (the sample repeated with unique names, 748,351 bytes)
in 796 ms. Search over 4 questions × 5 runs: p50 0.28 ms / p95 2.2 ms on
60 rows, p50 12 ms / p95 151 ms on 5,000 rows.

**Tests**: services/search `pytest` 129 passed (catalogues 32, catalogue
evals 8); pokedex-api jest 180 passed (catalogues 9); web vitest 192
passed (catalogue 14); adapter Playwright 59 passed, 1 skipped (desktop
has no bottom bar), including the Your data spec on desktop and phone
viewports, keyboard only, axe WCAG 2.2 A/AA clean in dark and light.

## Run it

```bash
cd services/search
uv run uvicorn pokedex_search.app:app --port 5310
curl -s localhost:5310/catalogues -H 'content-type: application/json' \
  -d "$(jq -Rs '{name: "outdoor-gear", content: .}' data/samples/outdoor-gear.csv)"
curl -s localhost:5310/catalogues/<id>/search -H 'content-type: application/json' \
  -d '{"q": "tents under 200", "answer": true}'
uv run python -m pokedex_search.catalogues.evals
```

In the web app, open **Your data** (web builds with the API), choose a
file or **Try the sample shop**, check the column roles and the problem
rows, then ask.

## What it does not do (yet)

- Catalogues live in one process's memory: a restart or a second replica
  does not have them. A shared store (and auth per customer) would come
  before production.
- No per-customer synonyms: `cheap` means the price column only when a
  column is called price, cost or a currency.
- Dates, units inside values (`2 kg` in a cell) and multi-value
  categories are read as text.
