"""The agent's tools: typed, read-only, over the catalogue and nothing else.

search(filter)        the hybrid search with a typed filter, best first
get_creature(name)    one creature's catalogue entry
compare(names)        two to four creatures stat by stat
evolution(name)       the whole evolution chain a creature is in

Every result carries `facts`: the catalogue line of each creature it
returned (answer.facts). The final answer is checked against those lines
only, so a name or a number the tools did not return cannot reach anyone.
"""

from __future__ import annotations

import time
from typing import Any

from pydantic import BaseModel, Field, ValidationError, field_validator

from ..answer import STATS, facts
from ..corpus import Creature
from ..query import Stat, _closest
from ..search import Searcher
from ..text import TYPE_WORDS

TOOL_NAMES = ("search", "get_creature", "compare", "evolution")


class ToolError(ValueError):
    """The call itself is wrong: an unknown tool or arguments that do not fit its schema."""


def _type(word: str) -> str:
    t = TYPE_WORDS.get(word.strip().lower())
    if t is None:
        raise ValueError(
            f"unknown type {word!r}; the types are {', '.join(sorted(set(TYPE_WORDS.values())))}"
        )
    return t


class SearchArgs(BaseModel):
    """Find creatures. Every field is optional; `text` is ranked by meaning."""

    model_config = {"extra": "forbid"}

    text: str = Field("", max_length=200, description="Words to rank by, e.g. 'glows at night'")
    types: list[str] = Field(default_factory=list, max_length=2, description="All of these types")
    sort_by: Stat | None = Field(None, description="Highest first")
    min_stats: dict[Stat, int] = Field(default_factory=dict, description="At least this value per stat")
    move: str | None = None
    ability: str | None = None
    evolves_from: str | None = Field(None, description="Only what this creature evolves into")
    evolves_into: str | None = Field(None, description="Only what evolves into this creature")
    evolves_with_item: bool = False
    limit: int = Field(5, ge=1, le=10)

    @field_validator("types")
    @classmethod
    def _types(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(_type(t) for t in value))


class NameArgs(BaseModel):
    model_config = {"extra": "forbid"}

    name: str = Field(min_length=1, max_length=40)


class CompareArgs(BaseModel):
    model_config = {"extra": "forbid"}

    names: list[str] = Field(min_length=2, max_length=4)


ARGS: dict[str, type[BaseModel]] = {
    "search": SearchArgs,
    "get_creature": NameArgs,
    "compare": CompareArgs,
    "evolution": NameArgs,
}

DESCRIPTIONS = {
    "search": "Find creatures in the catalogue by type, stats, move, ability or evolution, best first.",
    "get_creature": "One creature's catalogue entry: types, stats, size, abilities, evolution, moves.",
    "compare": "Compare two to four creatures stat by stat.",
    "evolution": "The evolution chain a creature belongs to, and the item it needs, if any.",
}


def tool_schemas() -> list[dict]:
    """The tools in the OpenAI-compatible `tools` shape (Ollama, llama.cpp and vLLM accept it)."""
    out = []
    for name in TOOL_NAMES:
        schema = ARGS[name].model_json_schema()
        schema.pop("title", None)
        for prop in schema.get("properties", {}).values():
            prop.pop("title", None)
        out.append(
            {
                "type": "function",
                "function": {"name": name, "description": DESCRIPTIONS[name], "parameters": schema},
            }
        )
    return out


class ToolResult(BaseModel):
    tool: str
    ok: bool
    data: dict[str, Any] = {}
    #: Why a valid call found nothing (an unknown creature); the model may try again.
    error: str | None = None
    #: Each returned creature's catalogue line: what the answer may say.
    facts: dict[str, str] = {}
    latency_ms: float = 0.0


def _stat(c: Creature, stat: str) -> int:
    return {"weight": c.weight, "height": c.height}.get(stat, c.stats.get(stat, 0))


class Toolbox:
    """Runs one validated tool call. Read-only: nothing here changes the catalogue."""

    def __init__(self, catalogue: list[Creature], searcher: Searcher) -> None:
        self.catalogue = catalogue
        self.searcher = searcher
        self.by_name = {c.name: c for c in catalogue}
        self.names = [c.name for c in catalogue]

    def validate(self, name: str, args: dict) -> BaseModel:
        if name not in ARGS:
            raise ToolError(f"unknown tool {name!r}; the tools are {', '.join(TOOL_NAMES)}")
        if not isinstance(args, dict):
            raise ToolError(f"{name}: arguments must be an object")
        try:
            return ARGS[name].model_validate(args)
        except ValidationError as e:
            first = e.errors()[0]
            where = ".".join(str(p) for p in first["loc"]) or name
            raise ToolError(f"{name}: {where}: {first['msg']}") from e

    def run(self, name: str, args: dict) -> ToolResult:
        """Raises ToolError for a call that does not fit; returns ok=False when it finds nothing."""
        valid = self.validate(name, args)
        start = time.perf_counter()
        result = getattr(self, f"_{name}")(valid)
        result.latency_ms = round((time.perf_counter() - start) * 1000, 3)
        return result

    def resolve(self, word: str) -> Creature | None:
        """A catalogue name, spelling forgiven (as the parser forgives it)."""
        w = word.strip().lower()
        if w in self.by_name:
            return self.by_name[w]
        if len(w) < 4:
            return None
        found = _closest(w, self.names, 1 if len(w) < 6 else 2)
        return self.by_name[found] if found else None

    def _missing(self, tool: str, word: str) -> ToolResult:
        return ToolResult(tool=tool, ok=False, error=f"no creature called {word!r} in the catalogue")

    def _search(self, a: SearchArgs) -> ToolResult:
        refine: dict[str, Any] = {
            "types": a.types,
            "sort_by": a.sort_by,
            "min_stats": dict(a.min_stats),
            "move": a.move,
            "ability": a.ability,
            "evolves_with_item": a.evolves_with_item,
        }
        for key in ("evolves_from", "evolves_into"):
            value = getattr(a, key)
            if value:
                c = self.resolve(value)
                if c is None:
                    return self._missing("search", value)
                refine[key] = c.name
        # Only the fields given: an empty one must not clear what `text` says ("ghost ones").
        refine = {k: v for k, v in refine.items() if v}
        if not refine and not a.text.strip():
            return ToolResult(tool="search", ok=False, error="give a filter or some words to search for")
        result = self.searcher.search(a.text.strip() or "creatures", a.limit, refine=refine or None)
        top = [self.by_name[h.name] for h in result.hits if h.name in self.by_name][: a.limit]
        shown = a.sort_by or next(iter(a.min_stats), None)
        rows = []
        for c in top:
            row: dict[str, Any] = {"name": c.name, "types": list(c.types)}
            if shown:
                row[shown] = _stat(c, shown)
            rows.append(row)
        data = {
            "filter": {k: v for k, v in result.parsed.model_dump().items() if k != "text"},
            "results": rows,
        }
        data["filter"]["text"] = a.text.strip()
        if not top:
            return ToolResult(tool="search", ok=False, data=data, error="nothing in the catalogue matches")
        return ToolResult(tool="search", ok=True, data=data, facts={c.name: facts(c) for c in top})

    def _get_creature(self, a: NameArgs) -> ToolResult:
        c = self.resolve(a.name)
        if c is None:
            return self._missing("get_creature", a.name)
        data = {
            "name": c.name,
            "types": list(c.types),
            "stats": dict(c.stats),
            "height": c.height,
            "weight": c.weight,
            "abilities": list(c.abilities),
            "evolves_from": c.evolves_from,
            "evolves_into": list(c.evolves_to),
            "item": c.evolution_item,
            "moves": [m.name for m in c.moves],
        }
        return ToolResult(tool="get_creature", ok=True, data=data, facts={c.name: facts(c)})

    def _compare(self, a: CompareArgs) -> ToolResult:
        found: list[Creature] = []
        for word in a.names:
            c = self.resolve(word)
            if c is None:
                return self._missing("compare", word)
            if c not in found:
                found.append(c)
        if len(found) < 2:
            return ToolResult(tool="compare", ok=False, error="name two different creatures to compare")
        stats = {s: {c.name: c.stats[s] for c in found} for s in STATS}
        stats["weight"] = {c.name: c.weight for c in found}
        stats["height"] = {c.name: c.height for c in found}
        higher = {}
        for s, values in stats.items():
            best = max(values.values())
            leaders = [n for n, v in values.items() if v == best]
            higher[s] = leaders[0] if len(leaders) == 1 else "tie"
        data = {"names": [c.name for c in found], "stats": stats, "higher": higher}
        return ToolResult(tool="compare", ok=True, data=data, facts={c.name: facts(c) for c in found})

    def _evolution(self, a: NameArgs) -> ToolResult:
        c = self.resolve(a.name)
        if c is None:
            return self._missing("evolution", a.name)
        root = c
        seen = {root.name}
        while root.evolves_from and root.evolves_from in self.by_name and root.evolves_from not in seen:
            root = self.by_name[root.evolves_from]
            seen.add(root.name)
        chain, queue = [], [root]
        while queue:
            node = queue.pop(0)
            if node.name in chain:
                continue
            chain.append(node.name)
            queue += [self.by_name[n] for n in node.evolves_to if n in self.by_name]
        data = {
            "name": c.name,
            "chain": chain,
            "evolves_from": c.evolves_from,
            "evolves_into": list(c.evolves_to),
            "item": c.evolution_item,
            "items": {n: self.by_name[n].evolution_item for n in chain if self.by_name[n].evolution_item},
        }
        return ToolResult(
            tool="evolution", ok=True, data=data, facts={n: facts(self.by_name[n]) for n in chain}
        )
