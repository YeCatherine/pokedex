"""A question about an uploaded catalogue -> filters its columns allow.

Data-driven, no model: category values found in the question filter on
their column ("tents"), comparisons with a number filter a numeric column
("under 200", "lighter than 1 kg"), superlatives sort ("cheapest",
"highest rated"). A numeric column is found from what its name says
(`price_eur` answers "price", "cost", "cheap", "eur", "€"). Words the parser
did not use are left for ranking.
"""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

from ..text import STOP, words
from .mapping import ColumnMapping, Item

#: What people call a numeric column, by a word in its name.
CONCEPTS: dict[str, tuple[str, ...]] = {
    "price": (
        "price",
        "cost",
        "eur",
        "euro",
        "usd",
        "dollar",
        "gbp",
        "pound",
        "€",
        "$",
        "£",
        "cheap",
        "expensive",
    ),
    "weight": ("weight", "mass", "kg", "kilo", "gram", "g", "lb", "light", "heavy"),
    "rating": ("rating", "rated", "star", "score", "review"),
    "capacity": ("capacity", "volume", "litre", "liter", "l", "size", "big", "large"),
}
#: Superlative or comparative word -> (concept, descending).
SUPERLATIVES: dict[str, tuple[str, bool]] = {
    "cheapest": ("price", False),
    "priciest": ("price", True),
    "lightest": ("weight", False),
    "heaviest": ("weight", True),
    "largest": ("capacity", True),
    "biggest": ("capacity", True),
    "roomiest": ("capacity", True),
    "smallest": ("capacity", False),
}
PHRASES: dict[str, tuple[str, bool]] = {
    "most expensive": ("price", True),
    "least expensive": ("price", False),
    "best rated": ("rating", True),
    "best-rated": ("rating", True),
    "top rated": ("rating", True),
    "top-rated": ("rating", True),
    "highest rated": ("rating", True),
    "highest-rated": ("rating", True),
    "lowest rated": ("rating", False),
    "worst rated": ("rating", False),
}
UPPER = (
    "under",
    "below",
    "less than",
    "at most",
    "no more than",
    "up to",
    "maximum",
    "max",
    "cheaper than",
    "lighter than",
    "smaller than",
)
LOWER = (
    "over",
    "above",
    "more than",
    "at least",
    "minimum",
    "min",
    "heavier than",
    "bigger than",
    "larger than",
    "more expensive than",
)
#: Comparatives that name their column.
IMPLIED = {
    "cheaper": "price",
    "expensive": "price",
    "lighter": "weight",
    "heavier": "weight",
    "bigger": "capacity",
    "larger": "capacity",
    "smaller": "capacity",
}
#: A category word after one of these is where or what for, not what ("a lamp for the tent").
CONTEXT = {"in", "inside", "for", "around", "near", "with", "on", "into", "from", "after", "over"}
DETERMINERS = {"the", "a", "an", "my", "your", "our", "their"}
TRUE = {"yes", "y", "true", "1"}
FALSE = {"no", "n", "false", "0"}

_OP = "|".join(sorted((re.escape(o) for o in UPPER + LOWER), key=len, reverse=True))
_COMPARE = re.compile(rf"\b(?P<op>{_OP})\s*(?P<cur>[€$£])?\s*(?P<num>\d+(?:\.\d+)?)\s*(?P<unit>[a-z€$£]+)?")
_BETWEEN = re.compile(
    r"\bbetween\s*(?P<cur>[€$£])?\s*(?P<lo>\d+(?:\.\d+)?)\s*(?:and|-)\s*[€$£]?\s*(?P<hi>\d+(?:\.\d+)?)"
    r"\s*(?P<unit>[a-z€$£]+)?"
)
_STARS = re.compile(r"(?P<num>\d(?:\.\d+)?)\s*(?:\+\s*)?stars?(?:\s+or\s+(?:more|better|higher|above))?")
_TOKEN = re.compile(r"[a-z0-9]+(?:[-.'][a-z0-9]+)*")


class Range(BaseModel):
    min: float | None = None
    max: float | None = None


class CatalogueQuery(BaseModel):
    """A question as filters on the catalogue's columns. Every field is optional."""

    text: str = Field("", description="Words left for ranking")
    names: list[str] = Field(default_factory=list, description="Items named in the question")
    #: Column -> accepted values (any of them).
    categories: dict[str, list[str]] = Field(default_factory=dict)
    ranges: dict[str, Range] = Field(default_factory=dict)
    sort_by: str | None = None
    descending: bool = True

    def structured(self) -> bool:
        return bool(self.categories or self.ranges or self.sort_by)


def stem(word: str) -> str:
    """Plural to singular, roughly: tents -> tent, boots -> boot (not "glass")."""
    if len(word) > 3 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def stem_terms(text: str) -> list[str]:
    """Index terms for a catalogue: words minus stop words, singular."""
    return [stem(w) for w in words(text) if w not in STOP]


def _parts(column: str) -> set[str]:
    return {stem(p) for p in re.split(r"[^a-z0-9€$£]+", column.lower()) if p}


class Parser:
    """Built once per catalogue from its mapping and values."""

    def __init__(self, mapping: ColumnMapping, items: list[Item]) -> None:
        self.mapping = mapping
        self.names = sorted({i.name for i in items}, key=len, reverse=True)
        self.values: dict[str, list[str]] = {}
        for c in mapping.categorical:
            seen = {i.categories[c] for i in items if c in i.categories}
            self.values[c] = sorted(seen, key=lambda v: (-len(v), v))
        # A word -> the numeric column it means.
        self.column_of: dict[str, str] = {}
        self.concept_of: dict[str, str] = {}
        for concept, said in CONCEPTS.items():
            column = next(
                (c for c in mapping.numeric if concept in _parts(c) or _parts(c) & set(said[:2])), None
            )
            if column:
                self.concept_of[concept] = column
                for w in said:
                    self.column_of.setdefault(stem(w), column)
        for c in mapping.numeric:
            for p in _parts(c):
                self.column_of[p] = c

    def _boolean(self, column: str) -> bool:
        return bool(self.values.get(column)) and all(v.lower() in TRUE | FALSE for v in self.values[column])

    def _column(
        self, unit: str | None, before: list[str], cur: str | None, implied: str | None
    ) -> str | None:
        if unit and stem(unit) in self.column_of:
            return self.column_of[stem(unit)]
        if cur:
            return self.concept_of.get("price")
        if implied:
            return self.concept_of.get(implied)
        for w in reversed(before[-3:]):
            if stem(w) in self.column_of:
                return self.column_of[stem(w)]
        if "price" in self.concept_of:
            return self.concept_of["price"]
        return self.mapping.numeric[0] if len(self.mapping.numeric) == 1 else None

    def parse(self, question: str) -> CatalogueQuery:
        q = question.lower()
        out = CatalogueQuery()
        spans: list[tuple[int, int]] = []

        def take(match: re.Match) -> None:
            spans.append(match.span())

        for name in self.names:
            at = q.find(name.lower())
            if at >= 0 and not any(s <= at < e for s, e in spans):
                out.names.append(name)
                spans.append((at, at + len(name)))

        def bound(column: str, lo: float | None = None, hi: float | None = None) -> None:
            r = out.ranges.setdefault(column, Range())
            if lo is not None:
                r.min = lo
            if hi is not None:
                r.max = hi

        for m in _BETWEEN.finditer(q):
            column = self._column(m["unit"], _TOKEN.findall(q[: m.start()]), m["cur"], None)
            if column:
                bound(column, float(m["lo"]), float(m["hi"]))
                take(m)
        for m in _COMPARE.finditer(q):
            if any(s <= m.start() < e for s, e in spans):
                continue
            op = m["op"]
            unit = m["unit"] if m["unit"] and (stem(m["unit"]) in self.column_of) else None
            implied = IMPLIED.get(op.split()[0]) or IMPLIED.get(op.split()[-2] if len(op.split()) > 1 else "")
            column = self._column(unit, _TOKEN.findall(q[: m.start()]), m["cur"], implied)
            if column is None:
                continue
            value = float(m["num"])
            if op in UPPER:
                bound(column, hi=value)
            else:
                bound(column, lo=value)
            end = m.end() if unit else m.end("num")
            spans.append((m.start(), end))
        if "rating" in self.concept_of:
            for m in _STARS.finditer(q):
                if not any(s <= m.start() < e for s, e in spans):
                    bound(self.concept_of["rating"], lo=float(m["num"]))
                    take(m)
        for phrase, (concept, desc) in PHRASES.items():
            at = q.find(phrase)
            if at >= 0 and concept in self.concept_of and not out.sort_by:
                out.sort_by, out.descending = self.concept_of[concept], desc
                spans.append((at, at + len(phrase)))
        rest = "".join(" " if any(s <= i < e for s, e in spans) else ch for i, ch in enumerate(q))
        tokens = _TOKEN.findall(rest)
        used = [False] * len(tokens)
        stems = [stem(t) for t in tokens]
        for i, t in enumerate(tokens):
            if t in SUPERLATIVES and SUPERLATIVES[t][0] in self.concept_of and not out.sort_by:
                concept, desc = SUPERLATIVES[t]
                out.sort_by, out.descending = self.concept_of[concept], desc
                used[i] = True
            elif t in ("highest", "most", "lowest", "least", "fewest") and i + 1 < len(tokens):
                column = self.column_of.get(stems[i + 1])
                if column and not out.sort_by:
                    out.sort_by, out.descending = column, t in ("highest", "most")
                    used[i] = used[i + 1] = True
        for column, values in self.values.items():
            if self._boolean(column):
                self._flag(column, values, tokens, stems, used, out)
                continue
            for value in values:
                want = [stem(t) for t in _TOKEN.findall(value.lower())]
                if not want:
                    continue
                n = len(want)
                for i in range(len(stems) - n + 1):
                    if stems[i : i + n] != want or any(used[i : i + n]):
                        continue
                    before = [t for t in tokens[max(0, i - 2) : i] if t not in DETERMINERS]
                    if before and before[-1] in CONTEXT:
                        continue
                    out.categories.setdefault(column, [])
                    if value not in out.categories[column]:
                        out.categories[column].append(value)
                    for j in range(i, i + n):
                        used[j] = True
        out.text = " ".join(t for t, u in zip(tokens, used, strict=True) if not u and t not in STOP)
        return out

    def _flag(self, column, values, tokens, stems, used, out) -> None:
        """A yes/no column named in the question: "waterproof jackets", "not waterproof"."""
        key = stem(column.lower())
        yes = next((v for v in values if v.lower() in TRUE), None)
        no = next((v for v in values if v.lower() in FALSE), None)
        for i, t in enumerate(tokens):
            negated = t == f"non-{key}" or t == f"not-{key}"
            if stems[i] != key and not negated:
                continue
            if i > 0 and tokens[i - 1] in ("not", "non", "no", "without"):
                negated = True
                used[i - 1] = True
            value = no if negated else yes
            if value:
                out.categories[column] = [value]
                used[i] = True
