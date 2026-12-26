"""The searchable catalogue.

data/creatures.json (the app's 30 fixture creatures) is the default, used by
tests, evals and `pnpm dev:offline`. SEARCH_CORPUS names another file of the same
shape: `pnpm dev` sets it to data/pokeapi-corpus.json, the real catalogue built by
`python -m pokedex_search.live_corpus`.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "data" / "creatures.json"


@dataclass(frozen=True)
class Move:
    name: str
    power: int
    type: str
    damage_class: str
    effect: str


@dataclass(frozen=True)
class Creature:
    id: int
    name: str
    display_name: str
    types: tuple[str, ...]
    abilities: tuple[str, ...]
    moves: tuple[Move, ...]
    stats: dict[str, int] = field(hash=False)
    height: int
    weight: int
    evolves_from: str | None
    evolves_to: tuple[str, ...]
    evolution_item: str | None
    genus: str | None = None
    looks: tuple[str, ...] = ()

    def text(self) -> str:
        """What lexical and vector search index: names, genus, looks, types, abilities, moves, evolution."""
        parts = [self.name, self.display_name, *self.types, *self.types, *self.abilities]
        if self.genus:
            parts += [self.genus, self.genus]
        parts += list(self.looks)
        for move in self.moves:
            parts += [move.name, move.effect]
        if self.evolves_from:
            parts.append(f"evolves from {self.evolves_from}")
        for target in self.evolves_to:
            parts.append(f"evolves into {target}")
        if self.evolution_item:
            parts.append(f"evolves with item {self.evolution_item}")
        return " ".join(parts)


def load(path: Path | str | None = None) -> list[Creature]:
    raw = json.loads(Path(path or os.environ.get("SEARCH_CORPUS") or DATA).read_text())
    return [
        Creature(
            id=c["id"],
            name=c["name"],
            display_name=c["displayName"],
            types=tuple(c["types"]),
            abilities=tuple(c["abilities"]),
            moves=tuple(
                Move(m["name"], m["power"], m["type"], m["damageClass"], m["effect"]) for m in c["moves"]
            ),
            stats=dict(c["stats"]),
            height=c["height"],
            weight=c["weight"],
            evolves_from=c["evolvesFrom"],
            evolves_to=tuple(c["evolvesTo"]),
            evolution_item=(c["evolution"] or {}).get("item"),
            genus=c.get("genus"),
            looks=tuple(v for v in (c.get("color"), c.get("shape"), c.get("habitat")) if v),
        )
        for c in raw
    ]
