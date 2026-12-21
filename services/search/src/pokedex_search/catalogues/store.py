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

#: Catalogues one client may hold; its next upload drops its own least recently used one.
MAX_CATALOGUES = 4
#: Catalogues this process holds for all clients at once (each up to MAX_ROWS rows).
MAX_HELD = 16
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
    #: The client namespace it was uploaded in ("" for callers that send none).
    owner: str = ""

    @property
    def skipped(self) -> int:
        return len({e.row for e in self.errors if e.action == "skipped"})


def catalogue_id(
    name: str, fmt: str | None, content: str, mapping: ColumnMapping | None, owner: str = ""
) -> str:
    """The same file, name, mapping and client give the same id, so a repeated upload is not stored twice."""
    parts: list = [name, fmt, content, mapping.model_dump() if mapping else None]
    if owner:
        parts.append(owner)
    key = json.dumps(parts, sort_keys=True)
    return "c" + hashlib.sha256(key.encode()).hexdigest()[:15]


@dataclass
class CatalogueStore:
    """Catalogues by client, safe to share across FastAPI's worker threads.

    Every catalogue belongs to the client namespace (`owner`) it was
    uploaded in, and only that namespace can read it. A client holds at most
    `per_client`; past that its own least recently used one goes. When the
    whole store is full (`capacity`), the least recently used catalogue of
    the client holding the most goes, so a client uploading a lot drops its
    own work before anyone else's (docs/adr/0011-catalogues-per-client.md).

    One lock guards the lookups, inserts, recency moves and evictions. The
    slow part (reading and indexing a file) runs outside it, so a big upload
    never stalls searches; the id is checked again before the insert, so two
    uploads of one file at once keep one catalogue.
    """

    embedder: Callable[[], Embedder] = HashingEmbedder
    capacity: int = MAX_HELD
    per_client: int = MAX_CATALOGUES
    _held: OrderedDict[str, Catalogue] = field(default_factory=OrderedDict)
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def add(
        self,
        name: str,
        content: str,
        fmt: Format | None = None,
        mapping: ColumnMapping | None = None,
        owner: str = "",
    ) -> Catalogue:
        """Reads, validates and indexes the file; CatalogueFileError when the whole file is unusable."""
        cid = catalogue_id(name, fmt, content, mapping, owner)
        if (known := self.get(cid, owner)) is not None:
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
        held = Catalogue(
            cid, name, columns, used, mapping is None, len(records), errors, index, build_ms, owner
        )
        with self._lock:
            if (raced := self._held.get(cid)) is not None:
                # Another upload of the same file finished first: keep that one.
                self._held.move_to_end(cid)
                return raced
            self._held[cid] = held
            self._evict(owner)
        return held

    def _evict(self, owner: str) -> None:
        """Under the lock: the owner's own oldest past its share, then the biggest holder's oldest."""
        mine = [cid for cid, c in self._held.items() if c.owner == owner]
        for cid in mine[: max(0, len(mine) - self.per_client)]:
            del self._held[cid]
        while len(self._held) > self.capacity:
            counts: dict[str, int] = {}
            for c in self._held.values():
                counts[c.owner] = counts.get(c.owner, 0) + 1
            most = max(counts.values())
            # _held runs from least to most recently used: the first catalogue of a biggest holder goes.
            victim = next(cid for cid, c in self._held.items() if counts[c.owner] == most)
            del self._held[victim]

    def get(self, cid: str, owner: str = "") -> Catalogue | None:
        """The catalogue, only for the client namespace that uploaded it."""
        with self._lock:
            held = self._held.get(cid)
            if held is None or held.owner != owner:
                return None
            self._held.move_to_end(cid)
            return held
