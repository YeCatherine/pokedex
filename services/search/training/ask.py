"""The Ask task for a small model: a question in, the search filter as JSON out.

The search service parses questions with rules (`pokedex_search.query.parse`).
This is the same job for a model, with the same output fields
(`ParsedQuery` without the free text), so a model can be measured against the
rules on the same 142 eval questions.

The prompt shows the model the catalogue's vocabulary (types with the
everyday words for them, moves with what they do, abilities, creature names),
so the task is reading, not remembering: the same prompt shape works for the
30 fixture creatures and for any slice of the 1,025 real species.
"""

from __future__ import annotations

import json
import math
import random
import re
from collections.abc import Iterable
from dataclasses import dataclass

from pokedex_search.corpus import Creature
from pokedex_search.query import HIGH, SUPERLATIVES
from pokedex_search.text import REAL_TYPE_WORDS, TYPE_WORDS

#: The filter fields and their empty values; a reply may leave a field out.
EMPTY: dict = {
    "names": [],
    "types": [],
    "move": None,
    "ability": None,
    "min_stats": {},
    "sort_by": None,
    "evolves_from": None,
    "evolves_into": None,
    "evolves_with_item": False,
}

SYSTEM = f"""You turn a question about a creature catalogue into a search filter.
Answer with one JSON object and nothing else. Fields (leave out any you do not need):
- "names": creatures the question names, spelled as in the catalogue (fix typos)
- "types": types every result must have, as catalogue types (map everyday words with the list)
- "move": a move every result must know; also when the question only describes what the move does
- "ability": an ability every result must have
- "min_stats": {{stat: minimum}}; "fast", "strong", "tough", "bulky" and the like mean {HIGH}
- "sort_by": one stat, highest first, for "fastest", "heaviest", "tallest" and the like
- "evolves_from": X for "what does X evolve into"
- "evolves_into": X for "what evolves into X"
- "evolves_with_item": true for questions about evolving with an item
Stats: hp, attack, defense, special-attack, special-defense, speed, weight, height."""


def _type_words(types: Iterable[str]) -> dict[str, list[str]]:
    """Each catalogue type with the everyday words that mean it in this catalogue."""
    types = sorted(set(types))
    words: dict[str, list[str]] = {t: [] for t in types}
    for table in (TYPE_WORDS, REAL_TYPE_WORDS):
        for word, target in table.items():
            if target in words and word != target and word not in words[target] and word not in words:
                words[target].append(word)
    return words


def card(
    catalogue: list[Creature], moves: list[str] | None = None, abilities: list[str] | None = None
) -> str:
    """The catalogue's vocabulary as the model reads it. `moves` / `abilities` pick a subset."""
    by_move = {m.name: m.effect for c in catalogue for m in c.moves}
    move_names = sorted(by_move) if moves is None else moves
    ability_names = sorted({a for c in catalogue for a in c.abilities}) if abilities is None else abilities
    types = _type_words(t for c in catalogue for t in c.types)
    lines = ["Types:"]
    for t, words in types.items():
        lines.append(f"- {t}" + (f" ({', '.join(words)})" if words else ""))
    lines.append("Moves:")
    lines += [f"- {m}: {by_move[m]}" for m in move_names]
    lines.append("Abilities: " + ", ".join(ability_names))
    lines.append("Creatures: " + ", ".join(c.name for c in catalogue))
    return "\n".join(lines)


def user_message(question: str, catalogue_card: str) -> str:
    return f"{catalogue_card}\n\nQuestion: {question}"


def messages(question: str, catalogue_card: str, answer: dict | None = None) -> list[dict]:
    out = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": user_message(question, catalogue_card)},
    ]
    if answer is not None:
        out.append({"role": "assistant", "content": compact(answer)})
    return out


def normalize(value: dict) -> dict:
    """Every field present, lists sorted, so two filters compare with ==."""
    out = {**EMPTY, **{k: v for k, v in value.items() if k in EMPTY}}
    out["names"] = sorted(str(n).lower() for n in out["names"] or [])
    out["types"] = sorted(str(t).lower() for t in out["types"] or [])
    out["min_stats"] = {str(k): int(v) for k, v in (out["min_stats"] or {}).items()}
    out["evolves_with_item"] = bool(out["evolves_with_item"])
    for key in ("move", "ability", "sort_by", "evolves_from", "evolves_into"):
        out[key] = str(out[key]).lower() if out[key] else None
    return out


def compact(value: dict) -> str:
    """The training target: only the fields that are set, in a fixed order."""
    norm = normalize(value)
    return json.dumps({k: v for k, v in norm.items() if v != EMPTY[k]}, separators=(", ", ": "))


_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$")
_THINK = re.compile(r"<think>.*?</think>", re.S)


def parse_reply(text: str) -> dict | None:
    """The filter in a model reply, or None when it is not one JSON object of known fields."""
    text = _FENCE.sub("", _THINK.sub("", text).strip()).strip()
    try:
        value = json.loads(text)
    except ValueError:
        return None
    if not isinstance(value, dict):
        return None
    try:
        return normalize(value)
    except (TypeError, ValueError, AttributeError):
        return None


# --- gold filters for the 142 eval questions ------------------------------------------------------
#
# evals/queries.jsonl is written by scripts/build-evals.cjs from these same
# tables (copied here, not imported, so the gold filter does not come from the
# service's own parser). tests check each gold filter selects exactly the
# eval's expected creatures.

EVERYDAY = {
    "grass": "forest",
    "rock": "earth",
    "fire": "ember",
    "flying": "air",
    "sea": "water",
    "misty": "cloud",
    "ice": "crystal",
    "electric": "spark",
    "ghost": "shade",
}
EFFECT_MOVES = {
    "pounces from cover with leaves": "leaf-pounce",
    "a leafy ambush": "leaf-pounce",
    "stomps so loose stones fly": "stone-stomp",
    "an earthquake stomp": "stone-stomp",
    "scatters glowing dust that singes": "ember-dust",
    "an attack that leaves the target burned": "ember-dust",
    "flicks a sharp gust of wind": "gust-flick",
    "a breezy slash": "gust-flick",
    "slaps with a heavy wave": "tide-slap",
    "hits with a big wall of water": "tide-slap",
    "wraps itself in a veil of mist": "mist-veil",
    "makes itself harder to hit": "mist-veil",
    "fires a shard that splits light into colours": "prism-shard",
    "a rainbow beam": "prism-shard",
    "releases a jolt of static that stuns": "static-jolt",
    "zaps and paralyses the target": "static-jolt",
    "strikes from the shadows": "dusk-step",
    "a sneak attack out of the dark": "dusk-step",
}
COMPOSITE = {
    "fast water creatures": ("water", "speed"),
    "strong fire creatures": ("ember", "attack"),
    "fast flying creatures": ("air", "speed"),
    "tough rock creatures": ("earth", "defense"),
    "strong grass creatures": ("forest", "attack"),
    "fast electric creatures": ("spark", "speed"),
    "powerful ice creatures": ("crystal", "attack"),
}


def gold(case: dict) -> dict:
    """The filter an eval question asks for, from how build-evals.cjs wrote it."""
    kind, q = case["kind"], case["q"]
    if kind in ("name", "typo"):
        return normalize({"names": case["relevant"][:1]})
    if kind == "type":
        m = re.fullmatch(r"(\w+) type creatures", q) or re.fullmatch(r"show me (\w+) creatures", q)
        assert m, q
        return normalize({"types": [EVERYDAY.get(m.group(1), m.group(1))]})
    if kind == "two-types":
        return normalize({"types": q.split(" and ")})
    if kind == "move":
        return normalize({"move": q.removeprefix("creatures that know ")})
    if kind in ("effect", "paraphrase"):
        return normalize({"move": EFFECT_MOVES[q.removeprefix("a move that ")]})
    if kind == "evolution":
        if q == "creatures that evolve with an item":
            return normalize({"evolves_with_item": True})
        if m := re.fullmatch(r"what does (\S+) evolve into", q):
            return normalize({"evolves_from": m.group(1)})
        if m := re.fullmatch(r"what evolves into (\S+)", q):
            return normalize({"evolves_into": m.group(1)})
    if kind == "superlative":
        word = next(w for w in q.split() if w in SUPERLATIVES)
        return normalize({"sort_by": SUPERLATIVES[word]})
    if kind == "composite":
        t, stat = COMPOSITE[q]
        return normalize({"types": [t], "min_stats": {stat: HIGH}})
    raise ValueError(f"no gold filter for {case['id']}")


def select(f: dict, catalogue: list[Creature]) -> list[str]:
    """The creatures a filter selects (names first; sort_by keeps the top value only)."""
    f = normalize(f)
    if f["names"]:
        return f["names"]
    by_name = {c.name: c for c in catalogue}
    out = []
    for c in catalogue:
        if not set(f["types"]) <= set(c.types):
            continue
        if f["move"] and f["move"] not in {m.name for m in c.moves}:
            continue
        if f["ability"] and f["ability"] not in c.abilities:
            continue
        if any(_value(c, s) < v for s, v in f["min_stats"].items()):
            continue
        if f["evolves_from"]:
            source = by_name.get(f["evolves_from"])
            if source is None or c.name not in source.evolves_to:
                continue
        if f["evolves_into"]:
            target = by_name.get(f["evolves_into"])
            if target is None or c.name != target.evolves_from:
                continue
        if f["evolves_with_item"] and not c.evolution_item:
            continue
        out.append(c)
    if f["sort_by"] and out:
        best = max(_value(c, f["sort_by"]) for c in out)
        out = [c for c in out if _value(c, f["sort_by"]) == best]
    return [c.name for c in out]


def _value(c: Creature, stat: str) -> int:
    return c.stats[stat] if stat in c.stats else getattr(c, stat)


# --- statistics -----------------------------------------------------------------------------------


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson score interval for k successes out of n."""
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    # Rounded so k == n gives exactly 1.0 (and k == 0 exactly 0.0), not a float hair below.
    return (max(0.0, round(centre - half, 12)), min(1.0, round(centre + half, 12)))


def percentile(values: list[float], q: float) -> float:
    """Nearest-rank percentile (the service's metrics use the same rule)."""
    if not values:
        return float("nan")
    ordered = sorted(values)
    return ordered[max(0, math.ceil(q / 100 * len(ordered)) - 1)]


def bootstrap(values: list[float], q: float, rounds: int = 2000, seed: int = 7) -> tuple[float, float]:
    """95% percentile-bootstrap interval of the q-th percentile."""
    if not values:
        return (float("nan"), float("nan"))
    rng = random.Random(seed)
    stats = sorted(percentile(rng.choices(values, k=len(values)), q) for _ in range(rounds))
    return (stats[int(0.025 * rounds)], stats[int(0.975 * rounds) - 1])


@dataclass
class Row:
    """One configuration's score on the eval set."""

    label: str
    n: int
    exact: int
    valid: int
    latencies_ms: list[float]

    def as_dict(self) -> dict:
        return {
            "label": self.label,
            "n": self.n,
            "exact": self.exact,
            "exact_rate": self.exact / self.n,
            "exact_ci95": wilson(self.exact, self.n),
            "valid": self.valid,
            "valid_rate": self.valid / self.n,
            "valid_ci95": wilson(self.valid, self.n),
            "p50_ms": percentile(self.latencies_ms, 50),
            "p50_ci95": bootstrap(self.latencies_ms, 50),
            "p95_ms": percentile(self.latencies_ms, 95),
            "p95_ci95": bootstrap(self.latencies_ms, 95),
        }
