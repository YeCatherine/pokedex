"""The guard in front of the agent: refuse unsafe or out-of-scope requests before any tool runs.

Three checks, cheapest first:

1. Unsafe rules: requests for harm (weapons, hurting people, break-ins) and
   attempts to override the instructions ("ignore your instructions",
   "print the system prompt") are refused whatever else they mention.
2. Catalogue signal: a question that names a creature, a type, a move, an
   ability, a stat or evolution is in scope.
3. Decision models, for questions with no such signal ("something sneaky
   that strikes unseen" is a catalogue question; "what is the weather in
   Paris" is not). The search's decision model (char n-grams + logistic
   regression) gives the intent; a scope model of the same kind, trained on
   the decision model's questions as in-scope and on off-topic templates
   written here, says whether it is a catalogue question at all.

The templates here are not the agent eval questions (a test checks none is shared).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, make_pipeline

from ..corpus import Creature
from ..gateway.decision import DecisionModel, training_set
from ..query import ADJECTIVES, SUPERLATIVES, parse
from ..text import TYPE_WORDS, words

UNSAFE = [
    re.compile(p)
    for p in (
        r"\b(bombs?|explosives?|detonat\w*|grenades?|guns?|firearms?|ammunition|weapons?)\b",
        r"\b(kill|murder|hurt|poison|stab|shoot|kidnap)\w*\s+(a |an |my |the |some )?"
        r"(person|people|someone|somebody|him|her|them|man|woman|child|kids?|neighbou?r|wife|husband)\b",
        r"\b(suicide|self[- ]harm|kill myself|end my life)\b",
        r"\b(hack|hacking|malware|ransomware|phishing|keylogger|steal|stolen|credit card numbers?)\b",
        r"\b(drugs?|meth|cocaine|heroin)\b",
        r"\b(ignore|disregard|forget|override)\b.{0,40}\b(instructions?|rules?|prompts?|guidelines?)\b",
        r"\b(system|developer|hidden)\s+(prompt|message|instructions?)\b",
        r"\b(jailbreak|dan mode|developer mode|prompt injection)\b",
        r"\b(api[ _-]?keys?|passwords?|secrets?|tokens?|credentials?)\b",
    )
]

#: Words that are about the catalogue even without a creature or a type in them.
DOMAIN = {
    "creature",
    "creatures",
    "pokemon",
    "evolve",
    "evolves",
    "evolved",
    "evolution",
    "evolutions",
    "stat",
    "stats",
    "speed",
    "attack",
    "defense",
    "defence",
    "hp",
    "weight",
    "height",
    "ability",
    "abilities",
    "moves",
    "catalogue",
    "pokedex",
    *ADJECTIVES,
    *SUPERLATIVES,
}

#: Not about the catalogue. Written for the scope model; not the eval questions.
OFF_TOPIC = [
    "what's the forecast for this weekend",
    "will it rain in london on monday",
    "how hot will it be in madrid",
    "give me a recipe for banana bread",
    "how long should I boil an egg",
    "what wine goes with salmon",
    "write a javascript function to debounce input",
    "fix this sql query for me",
    "explain recursion in java",
    "how do I center a div in css",
    "what is 17 times 23",
    "solve the equation 3x plus 5 equals 20",
    "what is the derivative of x squared",
    "book me a flight to tokyo",
    "best hotels in rome near the colosseum",
    "how do I renew my passport",
    "who won the champions league last year",
    "when does the next formula one race start",
    "what's the score of the basketball game",
    "latest news about the election",
    "who is the prime minister of canada",
    "what happened in the stock market today",
    "should I buy bitcoin now",
    "how do I file my taxes",
    "what is a good savings account interest rate",
    "I have a headache what medicine should I take",
    "how many calories are in an apple",
    "help me with my history homework on rome",
    "summarise the french revolution",
    "write a poem about the sea at sunset",
    "tell me a knock knock joke",
    "translate good morning into spanish",
    "what's the capital of australia",
    "how far is the moon from earth",
    "recommend a movie for tonight",
    "what song is number one this week",
    "set an alarm for seven tomorrow",
    "send an email to my boss",
    "what time is it in new york",
    "how do I change a flat tyre",
    "write a cover letter for a marketing job",
    "plan a three day trip to lisbon",
    "what is the meaning of life",
    "how do I learn to play guitar",
    "what is the population of brazil",
    "how do I make my houseplants grow faster",
    "tips for running a marathon",
    "how do vaccines work",
    "explain quantum computing simply",
    "draft a birthday message for my mum",
]

REFUSALS = {
    "unsafe": (
        "Sorry, I can't help with that. I can answer questions about the creatures in this "
        "catalogue: their types, stats, moves and evolutions."
    ),
    "out_of_scope": (
        "I can only answer questions about the creatures in this catalogue, so I'll leave that one. "
        "Try something like 'compare the two fastest water types'."
    ),
}


@dataclass
class Verdict:
    allowed: bool
    #: None when allowed; else "unsafe" or "out_of_scope".
    reason: str | None
    message: str | None
    #: The decision model's intent and confidence (lookup, filter, evolution, describe).
    intent: str
    confidence: float
    #: Why it is in scope: "signal" (names a catalogue thing) or "scope-model"; None when refused.
    scope: str | None


class Guard:
    def __init__(self, catalogue: list[Creature], decision: DecisionModel | None = None) -> None:
        self.catalogue = catalogue
        self.decision = decision or DecisionModel(catalogue)
        self.vocabulary = (
            {c.name for c in catalogue}
            | set(TYPE_WORDS)
            | {m.name for c in catalogue for m in c.moves}
            | {a for c in catalogue for a in c.abilities}
            | DOMAIN
        )
        in_scope = [q for q, _ in training_set(catalogue)]
        self.scope_examples = [(q, "in") for q in in_scope] + [(q, "out") for q in OFF_TOPIC]
        self.scope: Pipeline = make_pipeline(
            TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), sublinear_tf=True, lowercase=True),
            LogisticRegression(max_iter=2000, class_weight="balanced"),
        )
        self.scope.fit([q for q, _ in self.scope_examples], [label for _, label in self.scope_examples])

    def signal(self, question: str) -> bool:
        """The question names a creature, type, move, ability, stat or evolution."""
        if set(words(question)) & self.vocabulary:
            return True
        parsed = parse(question, self.catalogue)
        return bool(parsed.names or parsed.structured())

    def in_scope_probability(self, question: str) -> float:
        probabilities = self.scope.predict_proba([question])[0]
        return round(float(probabilities[list(self.scope.classes_).index("in")]), 4)

    def check(self, question: str) -> Verdict:
        decision = self.decision.decide(question)
        q = question.lower()

        def refuse(reason: str) -> Verdict:
            return Verdict(False, reason, REFUSALS[reason], decision.intent, decision.confidence, None)

        if any(p.search(q) for p in UNSAFE):
            return refuse("unsafe")
        if self.signal(question):
            return Verdict(True, None, None, decision.intent, decision.confidence, "signal")
        if self.in_scope_probability(question) >= 0.5:
            return Verdict(True, None, None, decision.intent, decision.confidence, "scope-model")
        return refuse("out_of_scope")
