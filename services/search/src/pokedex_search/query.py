"""Natural-language query -> a typed filter (the structured output of this service).

Rule-based on purpose for phase 1: deterministic, fast and testable, and the
contract (ParsedQuery) is what a model-backed parser will have to fill in
later. Anything it does not understand stays in `text` for ranking.
"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, Field

from .corpus import Creature
from .text import STOP, catalogue_type, edit_distance, words

Stat = Literal["hp", "attack", "defense", "special-attack", "special-defense", "speed", "weight", "height"]

#: Base stat (out of about 100) that "fast", "strong" and the like mean.
HIGH = 75

ADJECTIVES: dict[str, Stat] = {
    "fast": "speed",
    "quick": "speed",
    "speedy": "speed",
    "strong": "attack",
    "powerful": "attack",
    "hard-hitting": "attack",
    "tough": "defense",
    "sturdy": "defense",
    "defensive": "defense",
    "tanky": "defense",
    "healthy": "hp",
    "bulky": "hp",
}
SUPERLATIVES: dict[str, Stat] = {
    "fastest": "speed",
    "quickest": "speed",
    "strongest": "attack",
    "toughest": "defense",
    "sturdiest": "defense",
    "heaviest": "weight",
    "tallest": "height",
    "biggest": "height",
}


class ParsedQuery(BaseModel):
    """A search request as structured fields. Every field is optional."""

    text: str = Field("", description="Words left for ranking")
    names: list[str] = Field(
        default_factory=list, description="Creatures named in the query (spelling forgiven)"
    )
    types: list[str] = Field(default_factory=list, description="All of these types")
    move: str | None = None
    ability: str | None = None
    min_stats: dict[str, int] = Field(default_factory=dict)
    sort_by: Stat | None = Field(None, description="Highest first")
    evolves_from: str | None = Field(None, description="Results are what this creature evolves into")
    evolves_into: str | None = Field(None, description="Results are what evolves into this creature")
    evolves_with_item: bool = False

    def structured(self) -> bool:
        return bool(
            self.types
            or self.move
            or self.ability
            or self.min_stats
            or self.sort_by
            or self.evolves_from
            or self.evolves_into
            or self.evolves_with_item
        )


def _closest(word: str, options: list[str], limit: int) -> str | None:
    best = min(options, key=lambda o: edit_distance(word, o, limit))
    return best if edit_distance(word, best, limit) <= limit else None


def parse(query: str, catalogue: list[Creature]) -> ParsedQuery:
    names = [c.name for c in catalogue]
    moves = sorted({m.name for c in catalogue for m in c.moves})
    abilities = sorted({a for c in catalogue for a in c.abilities})
    q = query.lower().strip()
    out = ParsedQuery()
    used: set[str] = set()

    def creature_after(pattern: str) -> str | None:
        match = re.search(pattern, q)
        if not match:
            return None
        found = _closest(match.group("n"), names, 2)
        if found:
            used.update(words(match.group(0)))
        return found

    out.evolves_from = creature_after(
        r"(?:what does|what do) (?P<n>[a-z-]+) evolve (?:into|to)"
    ) or creature_after(r"(?:evolutions? of|evolves? from|evolved from|next form of) (?P<n>[a-z-]+)")
    out.evolves_into = creature_after(
        r"(?:what|which) (?:creature )?evolves? (?:into|to) (?P<n>[a-z-]+)"
    ) or (creature_after(r"(?:pre-?evolution of|before) (?P<n>[a-z-]+)"))
    if re.search(r"\b(?:with|using|by) an? (?:item|stone)\b|\bitem evolution\b", q):
        out.evolves_with_item = True
        used.update({"with", "using", "by", "a", "an", "item", "stone", "evolve", "evolves", "evolution"})

    types = {t for c in catalogue for t in c.types}
    tokens = words(q)
    for token in tokens:
        if token in used or token in STOP:
            continue
        kind = catalogue_type(token, types)
        if kind is not None and kind not in out.types:
            out.types.append(kind)
            used.add(token)
        elif kind is not None:
            used.add(token)
        elif token in SUPERLATIVES:
            out.sort_by = SUPERLATIVES[token]
            used.add(token)
        elif token in ADJECTIVES:
            out.min_stats[ADJECTIVES[token]] = HIGH
            used.add(token)
        elif token in moves:
            out.move = token
            used.update(words(token))
        elif token in abilities:
            out.ability = token
            used.update(words(token))

    for token in tokens:
        if token in used or token in STOP or len(token) < 4:
            continue
        found = _closest(token, names, 1 if len(token) < 6 else 2)
        if found and found not in out.names and found not in (out.evolves_from, out.evolves_into):
            out.names.append(found)
            used.add(token)

    out.text = " ".join(t for t in tokens if t not in used and t not in STOP)
    return out
