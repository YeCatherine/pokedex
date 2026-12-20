"""One in-memory index per uploaded catalogue, searched like the creature catalogue.

The same parts as `search.Searcher`: BM25 and an embedder, fused with
reciprocal rank fusion, after the filters the question gives. Only the
parser (`query.Parser`) and the item shape are specific to uploads.
"""

from __future__ import annotations

from array import array
from dataclasses import dataclass, field

from opentelemetry import trace
from pydantic import BaseModel

from ..bm25 import BM25
from ..embed import Embedder, HashingEmbedder, cosine
from ..search import Options, _Timer, reciprocal_rank_fusion
from ..text import edit_distance
from .mapping import ColumnMapping, Item
from .query import CatalogueQuery, Parser, stem_terms

tracer = trace.get_tracer("pokedex_search.catalogues")


class CatalogueHit(BaseModel):
    id: str
    name: str
    score: float
    why: list[str]
    #: The row's categories and numbers, for display.
    fields: dict[str, str | float | None]


class CatalogueResult(BaseModel):
    query: str
    parsed: CatalogueQuery
    hits: list[CatalogueHit]
    timings_ms: dict[str, float]
    #: Per categorical column: how many items each value would give with the other filters kept.
    facets: dict[str, dict[str, int]] = {}


def _matches(item: Item, p: CatalogueQuery, skip: str | None = None) -> bool:
    for column, values in p.categories.items():
        if column != skip and item.categories.get(column, "").lower() not in {v.lower() for v in values}:
            return False
    for column, r in p.ranges.items():
        v = item.numbers.get(column)
        if v is None or (r.min is not None and v < r.min) or (r.max is not None and v > r.max):
            return False
    return True


@dataclass
class CatalogueIndex:
    id: str
    name: str
    mapping: ColumnMapping
    items: list[Item]
    embedder: Embedder = field(default_factory=HashingEmbedder)
    options: Options = field(default_factory=Options)

    def __post_init__(self) -> None:
        texts = [i.searchable() for i in self.items]
        self.bm25 = BM25([stem_terms(t) for t in texts])
        # float32: a 5,000-row catalogue's vectors take about 10 MB instead of 80.
        self.vectors = [array("f", v) for v in self.embedder.embed(texts)] if texts else []
        self.parser = Parser(self.mapping, self.items)
        self.by_id = {i.id: i for i in self.items}
        self._name_words = [[w for w in stem_terms(i.name) if len(w) >= 5] for i in self.items]

    def search(self, query: str, k: int = 10) -> CatalogueResult:
        timings: dict[str, float] = {}
        with tracer.start_as_current_span("catalogue.parse") as span, _Timer("parse", timings):
            parsed = self.parser.parse(query) if self.options.parser else CatalogueQuery(text=query)
            span.set_attribute("search.structured", parsed.structured())
        with tracer.start_as_current_span("catalogue.filter"), _Timer("filter", timings):
            pool = [n for n, item in enumerate(self.items) if _matches(item, parsed)]
            facets: dict[str, dict[str, int]] = {}
            for column in self.mapping.categorical:
                counts: dict[str, int] = {}
                for item in self.items:
                    value = item.categories.get(column)
                    if value and _matches(item, parsed, skip=column):
                        counts[value] = counts.get(value, 0) + 1
                facets[column] = dict(sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])))
        text = " ".join([parsed.text, *parsed.names]).strip()
        words = stem_terms(text)
        scores = {n: 0.0 for n in pool}
        why: dict[int, list[str]] = {n: [] for n in pool}
        if parsed.structured():
            for n in pool:
                why[n].append("matches the filter")
        rankings: list[list[int]] = []
        if self.options.lexical and words:
            with tracer.start_as_current_span("catalogue.lexical"), _Timer("lexical", timings):
                lexical = self.bm25.scores(words)
                ranked = sorted((n for n in pool if lexical[n] > 0), key=lambda n: -lexical[n])
                rankings.append(ranked)
                for n in ranked[:3]:
                    why[n].append("words match")
        if self.options.vector and words:
            with tracer.start_as_current_span("catalogue.vector") as span, _Timer("vector", timings):
                span.set_attribute("search.embedder", self.embedder.name)
                q = self.embedder.embed_query(text)
                similarity = {n: cosine(q, self.vectors[n]) for n in pool}
                ranked = sorted((n for n in pool if similarity[n] > 0.05), key=lambda n: -similarity[n])
                rankings.append(ranked)
                for n in ranked[:3]:
                    why[n].append("similar wording")
        with tracer.start_as_current_span("catalogue.fuse"), _Timer("fuse", timings):
            for n, fused in reciprocal_rank_fusion(rankings).items():
                scores[n] += fused
            if self.options.fuzzy_names:
                for n in pool:
                    if self.items[n].name in parsed.names:
                        scores[n] += 1.0
                        why[n].append("name")
                # Only words the catalogue does not use can be typos ("night" is not "light").
                long_words = [w for w in stem_terms(query) if len(w) >= 5 and w not in self.bm25.idf]
                for n in pool:
                    # Up to one typo in a word, two in a long one (short words are close
                    # to too many others: "water", "winter").
                    close = [
                        d
                        for w in long_words
                        for nw in self._name_words[n]
                        if w != nw and (d := edit_distance(w, nw, 2)) <= (1 if len(w) < 8 else 2)
                    ]
                    d = min(close, default=0)
                    if d:
                        scores[n] += 0.5 / d
                        why[n].append("name, spelled differently")
            order = sorted(pool, key=lambda n: (-scores[n], self.items[n].row))
            if parsed.sort_by:
                column, sign = parsed.sort_by, -1 if parsed.descending else 1
                known = [n for n in order if self.items[n].numbers.get(column) is not None]
                known.sort(key=lambda n: sign * self.items[n].numbers[column])  # type: ignore[operator]
                order = known
                for n in order[:1]:
                    why[n].append(f"{'highest' if parsed.descending else 'lowest'} {column}")
            elif not parsed.structured():
                order = [n for n in order if scores[n] > 0]
        hits = [
            CatalogueHit(
                id=self.items[n].id,
                name=self.items[n].name,
                score=round(scores[n], 4),
                why=why[n],
                fields=self.items[n].fields(),
            )
            for n in order[:k]
        ]
        return CatalogueResult(query=query, parsed=parsed, hits=hits, timings_ms=timings, facets=facets)
