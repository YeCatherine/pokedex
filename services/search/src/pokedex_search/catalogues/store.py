"""The catalogues this process holds: in memory, by id, the least recently used dropped first."""

from __future__ import annotations

import hashlib
import json
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field

from opentelemetry import trace

from ..embed import Embedder, HashingEmbedder
from .index import CatalogueIndex
from .load import Format, RowError, read_records
from .mapping import ColumnMapping, build_items, check_mapping, infer_mapping

#: Catalogues held at once (each up to MAX_ROWS rows).
MAX_CATALOGUES = 8
tracer = trace.get_tracer("pokedex_search.catalogues")


@dataclass
class Catalogue:
    id: str
    name: str
    columns: list[str]
    mapping: ColumnMapping
    #: True when the mapping came from the file, False when the person gave it.
    inferred: bool
    rows: int
    errors: list[RowError]
    index: CatalogueIndex
    build_ms: float

    @property
    def skipped(self) -> int:
        return len({e.row for e in self.errors if e.action == "skipped"})


def catalogue_id(name: str, fmt: str | None, content: str, mapping: ColumnMapping | None) -> str:
    """The same file, name and mapping give the same id, so a repeated upload is not stored twice."""
    key = json.dumps([name, fmt, content, mapping.model_dump() if mapping else None], sort_keys=True)
    return "c" + hashlib.sha256(key.encode()).hexdigest()[:15]


@dataclass
class CatalogueStore:
    """Safe to share across FastAPI's worker threads.

    One lock guards the lookups, inserts, recency moves and evictions. The
    slow part (reading and indexing a file) runs outside it, so a big upload
    never stalls searches; the id is checked again before the insert, so two
    uploads of one file at once keep one catalogue.
    """

    embedder: Callable[[], Embedder] = HashingEmbedder
    capacity: int = MAX_CATALOGUES
    _held: OrderedDict[str, Catalogue] = field(default_factory=OrderedDict)
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def add(
        self, name: str, content: str, fmt: Format | None = None, mapping: ColumnMapping | None = None
    ) -> Catalogue:
        """Reads, validates and indexes the file; CatalogueFileError when the whole file is unusable."""
        cid = catalogue_id(name, fmt, content, mapping)
        if (known := self.get(cid)) is not None:
            return known
        with tracer.start_as_current_span("catalogue.upload") as span:
            start = time.perf_counter()
            columns, records, errors = read_records(content, fmt)
            used = mapping or infer_mapping(columns, records)
            check_mapping(used, columns)
            items = build_items(records, used, errors)
            errors.sort(key=lambda e: e.row)
            index = CatalogueIndex(cid, name, used, items, embedder=self.embedder())
            build_ms = round((time.perf_counter() - start) * 1000, 2)
            span.set_attribute("catalogue.rows", len(records))
            span.set_attribute("catalogue.items", len(items))
            span.set_attribute("catalogue.row_errors", len(errors))
        held = Catalogue(cid, name, columns, used, mapping is None, len(records), errors, index, build_ms)
        with self._lock:
            if (raced := self._held.get(cid)) is not None:
                # Another upload of the same file finished first: keep that one.
                self._held.move_to_end(cid)
                return raced
            self._held[cid] = held
            while len(self._held) > self.capacity:
                self._held.popitem(last=False)
        return held

    def get(self, cid: str) -> Catalogue | None:
        with self._lock:
            held = self._held.get(cid)
            if held is not None:
                self._held.move_to_end(cid)
            return held
