"""Decision model: a small non-LLM classifier that says what kind of question this is.

Only `describe` questions ("an attack that leaves the target burned") are
sent to the LLM re-ranker; names, filters and evolution questions are
answered by the rules and indexes alone. Character n-grams + logistic
regression, trained in well under a second from templates built here,
written separately from the eval questions (a test checks none is shared).
"""

from __future__ import annotations

import random
from dataclasses import dataclass

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, make_pipeline

from ..corpus import Creature

INTENTS = ("lookup", "filter", "evolution", "describe")

#: Eval kind -> intent, to measure the model on the eval set.
KIND_TO_INTENT = {
    "name": "lookup",
    "typo": "lookup",
    "type": "filter",
    "two-types": "filter",
    "move": "filter",
    "superlative": "filter",
    "composite": "filter",
    "evolution": "evolution",
    "effect": "describe",
    "paraphrase": "describe",
}

DESCRIBE = [
    "something sneaky that strikes unseen",
    "a creature that glows at night",
    "an icy breath attack",
    "an attack that knocks foes far away",
    "one that hides in the shadows",
    "a move for ambushing prey",
    "something that heals its friends",
    "a fluffy creature that floats",
    "an attack that soaks the opponent",
    "a creature living deep in caves",
    "a move that makes the ground shake",
    "an electric jolt that stuns",
    "a sneaky attack from behind",
    "something that sets the target on fire",
    "a gentle creature of the forest",
    "a blinding flash of light",
    "an attack with sharp crystals",
    "a hit that ignores defenses",
    "a creature that rides the wind",
    "a move that confuses the enemy",
    "a slow but very tough defender",
    "a spooky one that haunts ruins",
    "an attack made of falling rocks",
    "something that whips up a storm",
    "a fiery tackle",
    "a watery splash",
    "a shadowy strike",
    "a frosty bite",
    "a gusty push",
    "a rocky slam",
]


def _typo(name: str, rng: random.Random) -> str:
    i = rng.randrange(1, len(name) - 1)
    if rng.random() < 0.5:
        return name[:i] + name[i + 1 :]
    return name[: i - 1] + name[i] + name[i - 1] + name[i + 1 :]


def training_set(catalogue: list[Creature], seed: int = 7) -> list[tuple[str, str]]:
    rng = random.Random(seed)
    types = sorted({t for c in catalogue for t in c.types})
    moves = sorted({m for c in catalogue for m in c.moves}, key=lambda m: m.name)
    out: list[tuple[str, str]] = []
    for c in catalogue:
        n = c.name
        typo = _typo(n, rng)
        lookups = (
            f"tell me about {n}",
            f"look up {n}",
            f"{n} stats",
            f"{n} please",
            f"info on {typo}",
            f"{typo}?",
        )
        out += [(q, "lookup") for q in lookups]
        evolutions = (
            f"next form of {n}",
            f"{n} evolves to what",
            f"what does {n} turn into",
            f"previous form of {n}",
        )
        out += [(q, "evolution") for q in evolutions]
    for t in types:
        out += [(q, "filter") for q in (f"list every {t} one", f"all {t}-type ones", f"which ones are {t}")]
        out += [(q, "filter") for q in (f"find {t} creatures", f"{t} creatures to catch", f"only {t} type")]
        out += [(q, "filter") for q in (f"speedy {t} ones", f"sturdy {t} ones", f"powerful {t} creatures")]
    for a, b in zip(types, types[1:], strict=False):
        out += [(f"both {a} and {b} types", "filter"), (f"{a} plus {b}", "filter")]
    for m in moves:
        out += [(f"who learns {m.name}", "filter"), (f"anything with {m.name}", "filter")]
        out += [(f"creatures able to use {m.name}", "filter")]
        out += [(f"creatures with the {m.name} move", "filter")]
        effect = m.effect.rstrip(".").lower()
        out += [(f"an attack where it {effect}", "describe")]
    superlatives = (
        "slowest creature",
        "the biggest one",
        "lightest creature",
        "highest attack",
        "the weakest one",
    )
    out += [(q, "filter") for q in superlatives]
    out += [(q, "evolution") for q in ("evolves using an item", "creatures that evolve with a stone")]
    out += [(q, "describe") for q in DESCRIBE]
    return out


@dataclass
class Decision:
    intent: str
    confidence: float

    @property
    def needs_llm(self) -> bool:
        return self.intent == "describe"


class DecisionModel:
    name = "decision:char-ngram-logreg"

    def __init__(self, catalogue: list[Creature]) -> None:
        data = training_set(catalogue)
        self.examples = data
        self.model: Pipeline = make_pipeline(
            TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), sublinear_tf=True, lowercase=True),
            LogisticRegression(max_iter=2000, alpha=0.25),
        )
        self.model.fit([q for q, _ in data], [label for _, label in data])

    def probabilities(self, question: str) -> dict[str, float]:
        """Each intent's probability, in the model's class order."""
        row = self.model.predict_proba([question])[0]
        return {str(c): float(p) for c, p in zip(self.model.classes_, row, strict=True)}

    def decide(self, question: str) -> Decision:
        probabilities = self.model.predict_proba([question])[0]
        best = int(probabilities.argmax())
        confidence = round(float(probabilities[best]), 4)
        return Decision(intent=str(self.model.classes_[best]), confidence=confidence)

    def export(self) -> dict:
        """The trained weights, for ports that only run the model (services/search-rs).

        A port reproduces `predict_proba` from these: char_wb n-grams of the
        lowercased question, counts -> 1 + ln(count) -> times idf -> L2
        normalised, then softmax(features . weights + intercept) over `classes`.
        """
        vectorizer = self.model.named_steps["tfidfvectorizer"]
        logreg = self.model.named_steps["logisticregression"]
        settings = (vectorizer.analyzer, vectorizer.lowercase, vectorizer.sublinear_tf, vectorizer.norm)
        if settings != ("char_wb", True, True, "l2") or not vectorizer.use_idf:
            raise ValueError(f"ports implement char_wb, lowercase, sublinear tf, l2, idf; got {settings}")
        idf = vectorizer.idf_
        features = {
            gram: [float(idf[j]), *(float(w) for w in logreg.coef_[:, j])]
            for gram, j in sorted(vectorizer.vocabulary_.items())
        }
        low, high = vectorizer.ngram_range
        return {
            "name": self.name,
            "ngram_range": [low, high],
            "classes": [str(c) for c in logreg.classes_],
            "intercept": [float(b) for b in logreg.intercept_],
            "needs_llm": ["describe"],
            "features": features,
        }
