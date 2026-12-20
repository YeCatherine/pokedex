"""Bring your own catalogue: upload a CSV or JSON of items and search it like the creature catalogue.

* `load`: read the file within the limits, one error per bad row.
* `mapping`: which column is the id, the name, searchable text, numbers, categories;
  inferred from the file, or given explicitly.
* `query`: a question becomes filters the columns allow (category values,
  number ranges, "cheapest").
* `index`: one in-memory index per catalogue (BM25 + embedder, fused with RRF).
* `answer`: facts answers and model answers checked against the rows.
* `store`: the catalogues this process holds, by id.
"""
