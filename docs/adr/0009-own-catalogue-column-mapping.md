# ADR 0009: Bring your own catalogue through an inferred, editable column mapping

Status: accepted, 2026-12-20

## Context

The search and answer pipeline should work on a customer's data (a shop's
CSV or JSON export), not only on the creature catalogue. Files differ in
column names and types, and they contain bad rows. The customer has to see
and correct how the file was read before trusting answers from it.

## Options

1. A fixed schema the customer must export to.
2. Ask an LLM to map the columns.
3. Infer a mapping deterministically (names first, then value shapes),
   return it, let the person edit it and send it back; validate every row
   against it and report problems by row.

## Decision

Option 3. `infer_mapping` picks the id, name, searchable text, numeric and
categorical columns (numeric when at least 80% of values parse; categorical
when short and at most 30 distinct values). The same parser, hybrid
retrieval and grounding check as the main search run on the uploaded rows.
The web "Your data" page shows the roles and the problem rows before the
first question.

## Trade-offs

- Gains: no model needed to onboard a file; the mapping is explainable and
  correctable; on the 34-question outdoor-gear eval, recall@5 1.000 and MRR
  0.985 (gate 0.90), and every facts answer is grounded (34/34).
- Costs: catalogues live in one process's memory (at most 8, 5 000 rows and
  1 MB each): a restart or a second replica loses them. No per-customer
  synonyms; dates, units in cells and multi-value categories are read as
  text. No auth per customer yet.

## Consequences

A shared store and per-customer auth come before production use. The
mapping is the contract: a future LLM suggestion would fill the same
`ColumnMapping` and go through the same validation.

## Implemented in

- `services/search/src/pokedex_search/catalogues/mapping.py`, `load.py`, `store.py`, `index.py`, `query.py`, `answer.py`, `evals.py`
- `services/search/tests/test_catalogues.py`, `test_catalogue_evals.py`; `services/search/evals/custom/`
- `packages/pokedex-api/src/catalogues/` (relay, upload body limits)
- `packages/pokedex/src/features/catalogue/` (Your data page, `MappingEditor.tsx`, `RowErrors.tsx`)
- [docs/custom-catalogue.md](../custom-catalogue.md)
