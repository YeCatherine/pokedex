"""Grounded answers over an uploaded catalogue.

The same machinery as the creature answers (`answer.GroundedAnswering`):
a facts answer built from the top rows, an optional local model given the
same rows as facts, and the same check before anyone sees a model answer
(citations are hits, every item name in the text is cited or asked about,
every number is in the cited rows or the question).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from ..answer import GroundedAnswering, SearchAnswerText, grounded_in_facts
from ..describe import Answerer, DescribeHit
from .index import CatalogueIndex, CatalogueResult
from .mapping import ColumnMapping, Item
from .query import CatalogueQuery

SYSTEM = (
    "You answer questions about items in a customer's catalogue. Use only the facts given, one line "
    "per item. Answer in one or two short sentences, name the best match first, use numbers only as "
    "they appear in the facts, and cite every item you mention by its exact name. "
    "If the facts do not answer the question, say so."
)

_NUMBER = re.compile(r"\d+")


def fmt(value: float) -> str:
    """1299.0 -> "1299", 0.45 -> "0.45": numbers as the file wrote them."""
    if value.is_integer():
        return str(int(value))
    return f"{value:.6f}".rstrip("0").rstrip(".")


def facts(item: Item, mapping: ColumnMapping, text_chars: int = 300) -> str:
    """One line of facts from the row: what the model may say about this item."""
    parts = [f"{c} {item.categories[c]}" for c in mapping.categorical if c in item.categories]
    parts += [f"{c} {fmt(v)}" for c, v in item.numbers.items() if v is not None]
    parts += [f"{c}: {item.texts[c][:text_chars]}" for c in mapping.text if c in item.texts]
    return f"{item.name}: " + "; ".join(parts) + ("" if parts and parts[-1].endswith(".") else ".")


def _join(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]


def _scope(p: CatalogueQuery) -> str:
    bits = [f"{column} {' or '.join(values)}" for column, values in p.categories.items()]
    for column, r in p.ranges.items():
        if r.min is not None and r.max is not None:
            bits.append(f"{column} {fmt(r.min)} to {fmt(r.max)}")
        elif r.max is not None:
            bits.append(f"{column} at most {fmt(r.max)}")
        elif r.min is not None:
            bits.append(f"{column} at least {fmt(r.min)}")
    return ", ".join(bits)


def facts_answer(p: CatalogueQuery, top: list[Item], mapping: ColumnMapping) -> tuple[str, list[str]]:
    """A one-sentence answer built only from the top rows."""
    if not top:
        return "", []
    scope = _scope(p)
    if p.sort_by:
        s = p.sort_by
        lead = [i for i in top[:3] if i.numbers.get(s) is not None]
        if lead:
            word = "highest" if p.descending else "lowest"
            among = f" among {scope}" if scope else ""
            text = f"{lead[0].name} has the {word} {s}{among} ({fmt(lead[0].numbers[s])})"  # type: ignore[arg-type]
            if len(lead) > 1:
                text += ", then " + _join([f"{i.name} ({fmt(i.numbers[s])})" for i in lead[1:]])  # type: ignore[arg-type]
            return text + ".", [i.name for i in lead]
    if p.names and top[0].name in p.names:
        return facts(top[0], mapping, text_chars=160), [top[0].name]
    lead = top[:3]
    shown = list(p.ranges) or mapping.numeric[:1]

    def detail(i: Item) -> str:
        bits = [i.categories[c] for c in mapping.categorical[:1] if c in i.categories]
        bits += [f"{c} {fmt(i.numbers[c])}" for c in shown if i.numbers.get(c) is not None]  # type: ignore[arg-type]
        return f"{i.name} ({', '.join(bits)})" if bits else i.name

    label = f"Matches for {scope}" if scope else "Best matches"
    return f"{label}: " + "; ".join(detail(i) for i in lead) + ".", [i.name for i in lead]


@dataclass
class CatalogueAnswerer(GroundedAnswering):
    index: CatalogueIndex
    #: The local model (an Answerer with SYSTEM); None means facts answers only.
    model: Answerer | None = None
    #: How many hits the answer may use.
    context: int = 5

    def _prepare(self, result: CatalogueResult):
        top = [self.index.by_id[h.id] for h in result.hits[: self.context] if h.id in self.index.by_id]
        if not top:
            return None, None
        text, cited = facts_answer(result.parsed, top, self.index.mapping)
        return top, SearchAnswerText(text=text, cited=cited, source="facts")

    def mentioned(self, text: str) -> set[str]:
        """Item names the text uses (whole words, any case)."""
        lower = text.lower()
        return {
            i.name
            for i in self.index.items
            if re.search(rf"(?<![a-z0-9]){re.escape(i.name.lower())}(?![a-z0-9])", lower)
        }

    def _checked(self, result: CatalogueResult, top: list[Item], text: str, cited: list[str]):
        cited = list(dict.fromkeys(cited))
        lines = {i.name: facts(i, self.index.mapping) for i in top}
        numbers = set(_NUMBER.findall(result.query))
        ok = grounded_in_facts(
            text, cited, lines, self.mentioned(text), set(result.parsed.names), numbers, creature_stats=False
        )
        return cited, ok

    def _hits(self, top: list[Item]) -> list[DescribeHit]:
        return [
            DescribeHit(id=i.row, name=i.name, score=0.0, description=facts(i, self.index.mapping))
            for i in top
        ]
