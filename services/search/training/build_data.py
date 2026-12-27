"""Training data for the Ask fine-tune: (question, filter JSON) chats, built from the catalogues.

uv run python -m training.build_data training/data        # writes train.jsonl, valid.jsonl

Two sources, each example with the prompt the eval uses (`ask.messages`):

- fixtures: the 30 creatures the evals ask about, with phrasings written
  here, never the eval's (questions that equal an eval question are dropped,
  and a test checks none is left);
- pokeapi: slices of 30 of the 1,025 real species, each with its own
  vocabulary card, so the model learns to read the card rather than to
  remember one catalogue.

Labels come from the catalogue itself (which creature knows which move, has
which type, evolves into which), never from the service's parser.
"""

from __future__ import annotations

import json
import random
import re
import sys
from collections.abc import Callable
from pathlib import Path

from pokedex_search import corpus
from pokedex_search.corpus import Creature
from pokedex_search.query import ADJECTIVES, HIGH, SUPERLATIVES
from pokedex_search.text import REAL_TYPE_WORDS, TYPE_WORDS

from . import ask

SEED = 20261226
ROOT = Path(__file__).resolve().parents[1]
EVALS = ROOT / "evals" / "queries.jsonl"
REAL = ROOT / "data" / "pokeapi-corpus.json"
SLICE = 30
VALID_SHARE = 0.1


def key(question: str) -> str:
    """Questions compare without case, punctuation or extra spaces."""
    return " ".join(re.findall(r"[a-z0-9-]+", question.lower()))


Example = dict
Make = Callable[[random.Random], tuple[str, str, dict] | None]


class Source:
    """One catalogue (or slice) and the question makers over it."""

    def __init__(self, name: str, catalogue: list[Creature], card: str) -> None:
        self.name, self.catalogue, self.card = name, catalogue, card
        self.by_name = {c.name: c for c in catalogue}
        self.types = sorted({t for c in catalogue for t in c.types})
        self.moves = sorted({m.name for c in catalogue for m in c.moves if f"- {m.name}:" in card})
        self.effects = {m.name: m.effect for c in catalogue for m in c.moves if m.name in self.moves}
        abilities = card.split("Abilities: ", 1)[1].split("\n", 1)[0].split(", ")
        self.abilities = sorted(a for a in abilities if a)
        table = TYPE_WORDS if name == "fixtures" else REAL_TYPE_WORDS
        self.words = {
            t: [t] + sorted(w for w, target in table.items() if target == t and w != t) for t in self.types
        }

    def word(self, rng: random.Random, t: str) -> str:
        return rng.choice(self.words[t])


# --- question makers ------------------------------------------------------------------------------


def name_q(s: Source, rng: random.Random):
    c = rng.choice(s.catalogue)
    shown = rng.choice([c.display_name, c.name])
    t = rng.choice(["tell me about {}", "who is {}", "{} details", "look up {}", "info on {}", "show me {}"])
    return "name", t.format(shown), {"names": [c.name]}


def _typo(rng: random.Random, name: str) -> str:
    i = rng.randrange(1, max(2, len(name) - 1))
    how = rng.choice(["drop", "double", "vowel"])
    if how == "drop":
        return name[:i] + name[i + 1 :]
    if how == "double":
        return name[:i] + name[i] + name[i:]
    vowels = "aeiou"
    spots = [j for j, ch in enumerate(name) if ch in vowels and j > 0]
    if not spots:
        return name[:i] + name[i + 1 :]
    j = rng.choice(spots)
    return name[:j] + rng.choice([v for v in vowels if v != name[j]]) + name[j + 1 :]


def typo_q(s: Source, rng: random.Random):
    c = rng.choice([c for c in s.catalogue if len(c.name) >= 5 and "-" not in c.name])
    typo = _typo(rng, c.name)
    if typo == c.name or typo in s.by_name:
        return None
    t = rng.choice(["{}", "find {}", "{} please", "where is {}", "{} stats"])
    return "typo", t.format(typo), {"names": [c.name]}


def type_q(s: Source, rng: random.Random):
    t = rng.choice(s.types)
    w = s.word(rng, t)
    tpl = rng.choice(
        [
            "list the {} ones",
            "which creatures are {} type",
            "any {} creatures?",
            "all {} types",
            "{} creatures only",
        ]
    )
    return "type", tpl.format(w), {"types": [t]}


def two_types_q(s: Source, rng: random.Random):
    pairs = sorted({tuple(sorted(c.types)) for c in s.catalogue if len(c.types) == 2})
    if not pairs:
        return None
    a, b = rng.choice(pairs)
    if rng.random() < 0.5:
        a, b = b, a
    wa, wb = s.word(rng, a), s.word(rng, b)
    tpl = rng.choice(
        ["creatures that are both {} and {}", "{} {} dual types", "{} plus {} types", "{} and also {}"]
    )
    return "two-types", tpl.format(wa, wb), {"types": [a, b]}


def move_q(s: Source, rng: random.Random):
    m = rng.choice(s.moves)
    tpl = rng.choice(
        [
            "who learns {}",
            "which ones can use {}",
            "{} users",
            "list everything with {}",
            "who has the move {}",
        ]
    )
    return "move", tpl.format(m), {"move": m}


def effect_q(s: Source, rng: random.Random):
    effects = list(s.effects.values())
    unique = [m for m in s.moves if s.effects[m].strip() and effects.count(s.effects[m]) == 1]
    if not unique:
        return None
    m = rng.choice(unique)
    effect = s.effects[m].rstrip(".").split(".")[0]
    effect = effect[0].lower() + effect[1:]
    tpl = rng.choice(
        [
            "which one has an attack that {}",
            "something whose move {}",
            "find a creature with a technique that {}",
            "who can use a move that {}",
        ]
    )
    return "effect", tpl.format(effect), {"move": m}


def ability_q(s: Source, rng: random.Random):
    a = rng.choice(s.abilities)
    tpl = rng.choice(["creatures with the {} ability", "who has {}", "which ones have the ability {}"])
    return "ability", tpl.format(a), {"ability": a}


def evolution_q(s: Source, rng: random.Random):
    pick = rng.random()
    if pick < 0.15:
        if not any(c.evolution_item for c in s.catalogue):
            return None
        tpl = rng.choice(
            [
                "creatures needing an item to evolve",
                "who evolves using a stone",
                "which ones evolve by an item",
            ]
        )
        return "evolution", tpl, {"evolves_with_item": True}
    if pick < 0.6:
        c = rng.choice([c for c in s.catalogue if any(t in s.by_name for t in c.evolves_to)] or [None])
        if c is None:
            return None
        tpl = rng.choice(
            [
                "what is the next form of {}",
                "{} evolves into what",
                "evolutions of {}",
                "what do {} turn into",
            ]
        )
        return "evolution", tpl.format(c.name), {"evolves_from": c.name}
    c = rng.choice([c for c in s.catalogue if c.evolves_from in s.by_name] or [None])
    if c is None:
        return None
    tpl = rng.choice(
        ["what comes before {}", "which creature evolves to {}", "pre-evolution of {}", "what evolves to {}"]
    )
    return "evolution", tpl.format(c.name), {"evolves_into": c.name}


def superlative_q(s: Source, rng: random.Random):
    word = rng.choice(sorted(SUPERLATIVES))
    stat = SUPERLATIVES[word]
    if rng.random() < 0.4:
        t = rng.choice(s.types)
        tpl = rng.choice(["the {} {} creature", "which {} one is the {}"])
        q = tpl.format(word, s.word(rng, t)) if tpl.startswith("the") else tpl.format(s.word(rng, t), word)
        return "superlative", q, {"types": [t], "sort_by": stat}
    tpl = rng.choice(["which is the {}", "the {} of them all", "find the {} creature", "who is {}"])
    return "superlative", tpl.format(word), {"sort_by": stat}


def composite_q(s: Source, rng: random.Random):
    adjective = rng.choice(sorted(ADJECTIVES))
    t = rng.choice(s.types)
    w = s.word(rng, t)
    tpl = rng.choice(["{} {} ones", "{1} creatures that are {0}", "any {} {} types", "show {} {} creatures"])
    return "composite", tpl.format(adjective, w), {"types": [t], "min_stats": {ADJECTIVES[adjective]: HIGH}}


MAKERS: list[tuple[Make, int]] = [
    (name_q, 3),
    (typo_q, 3),
    (type_q, 3),
    (two_types_q, 2),
    (move_q, 2),
    (effect_q, 3),
    (ability_q, 1),
    (evolution_q, 3),
    (superlative_q, 2),
    (composite_q, 2),
]


# --- sources --------------------------------------------------------------------------------------


def fixtures() -> Source:
    catalogue = corpus.load()
    return Source("fixtures", catalogue, ask.card(catalogue))


def real_slice(rng: random.Random, species: list[Creature]) -> Source:
    """30 random real species, their types, 12 of their moves and 10 of their abilities."""
    catalogue = sorted(rng.sample(species, SLICE), key=lambda c: c.id)
    by_name = {c.name: c for c in catalogue}
    # Keep evolution families together sometimes, so evolution questions have answers.
    for c in list(catalogue)[:5]:
        for other in (c.evolves_from, *c.evolves_to):
            if other and other not in by_name:
                extra = next((x for x in species if x.name == other), None)
                if extra:
                    catalogue.append(extra)
                    by_name[other] = extra
    catalogue.sort(key=lambda c: c.id)
    effects: dict[str, str] = {}
    for c in catalogue:
        for m in c.moves:
            effects.setdefault(m.name, m.effect)
    moves = sorted(rng.sample(sorted(effects), min(12, len(effects))))
    abilities = sorted({a for c in catalogue for a in c.abilities})
    abilities = sorted(rng.sample(abilities, min(10, len(abilities))))
    return Source("pokeapi", catalogue, ask.card(catalogue, moves=moves, abilities=abilities))


def _examples(source: Source, rng: random.Random, count: int, banned: set[str]) -> list[Example]:
    out, seen, tries = [], set(), 0
    weighted = [m for m, w in MAKERS for _ in range(w)]
    while len(out) < count and tries < count * 20:
        tries += 1
        made = rng.choice(weighted)(source, rng)
        if made is None:
            continue
        kind, question, label = made
        k = key(question)
        if k in banned or k in seen:
            continue
        if source.name == "fixtures" and not ask.select(label, source.catalogue):
            continue
        seen.add(k)
        out.append(
            {
                "source": source.name,
                "kind": kind,
                "question": question,
                "filter": ask.normalize(label),
                "messages": ask.messages(question, source.card, label),
            }
        )
    return out


def build(seed: int = SEED, fixture_count: int = 260, slices: int = 120, per_slice: int = 3) -> dict:
    rng = random.Random(seed)
    banned = {key(json.loads(line)["q"]) for line in EVALS.read_text().splitlines() if line.strip()}
    examples = _examples(fixtures(), rng, fixture_count, banned)
    species = corpus.load(REAL)
    for _ in range(slices):
        examples += _examples(real_slice(rng, species), rng, per_slice, banned)
    rng.shuffle(examples)
    # Held out by question, so a fixture question never sits in both splits.
    valid_keys: set[tuple[str, str]] = set()
    train, valid = [], []
    for e in examples:
        k = (e["source"], key(e["question"]))
        if k in valid_keys or (len(valid) < VALID_SHARE * len(examples) and rng.random() < VALID_SHARE * 1.5):
            valid_keys.add(k)
            valid.append(e)
        else:
            train.append(e)
    train = [e for e in train if (e["source"], key(e["question"])) not in valid_keys]
    return {"train": train, "valid": valid}


def main(argv: list[str]) -> int:
    out = Path(argv[0] if argv else ROOT / "training" / "data")
    out.mkdir(parents=True, exist_ok=True)
    data = build()
    for split, rows in data.items():
        path = out / f"{split}.jsonl"
        path.write_text("".join(json.dumps({"messages": e["messages"]}) + "\n" for e in rows))
        (out / f"{split}.meta.jsonl").write_text(
            "".join(
                json.dumps({k: e[k] for k in ("source", "kind", "question", "filter")}) + "\n" for e in rows
            )
        )
        kinds: dict[str, int] = {}
        for e in rows:
            kinds[e["kind"]] = kinds.get(e["kind"], 0) + 1
        print(f"{split}: {len(rows)} examples -> {path}", dict(sorted(kinds.items())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
