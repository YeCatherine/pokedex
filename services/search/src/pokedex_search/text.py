"""Tokenising, everyday words for the catalogue's types, and fuzzy name matching."""

from __future__ import annotations

import re

TYPES = ("forest", "earth", "ember", "air", "water", "cloud", "crystal", "spark", "shade")

#: Everyday words people use for each type.
TYPE_WORDS: dict[str, str] = {
    **{t: t for t in TYPES},
    "fire": "ember",
    "flame": "ember",
    "flames": "ember",
    "burning": "ember",
    "hot": "ember",
    "grass": "forest",
    "plant": "forest",
    "plants": "forest",
    "leafy": "forest",
    "woods": "forest",
    "ground": "earth",
    "rock": "earth",
    "rocky": "earth",
    "stone": "earth",
    "flying": "air",
    "wind": "air",
    "windy": "air",
    "bird": "air",
    "birds": "air",
    "wings": "air",
    "sea": "water",
    "ocean": "water",
    "aquatic": "water",
    "swimming": "water",
    "fog": "cloud",
    "mist": "cloud",
    "misty": "cloud",
    "sky": "cloud",
    "ice": "crystal",
    "icy": "crystal",
    "frozen": "crystal",
    "gem": "crystal",
    "electric": "spark",
    "electricity": "spark",
    "lightning": "spark",
    "thunder": "spark",
    "ghost": "shade",
    "dark": "shade",
    "shadow": "shade",
    "shadows": "shade",
    "night": "shade",
}

#: Everyday words for PokeAPI's own types, used when the catalogue is the real one
#: (its type names, "fire" or "grass", match themselves first).
REAL_TYPE_WORDS: dict[str, str] = {
    "flame": "fire",
    "flames": "fire",
    "burning": "fire",
    "hot": "fire",
    "plant": "grass",
    "plants": "grass",
    "leafy": "grass",
    "woods": "grass",
    "rocky": "rock",
    "stone": "rock",
    "bird": "flying",
    "birds": "flying",
    "wings": "flying",
    "wind": "flying",
    "sea": "water",
    "ocean": "water",
    "aquatic": "water",
    "swimming": "water",
    "icy": "ice",
    "frozen": "ice",
    "electricity": "electric",
    "lightning": "electric",
    "thunder": "electric",
    "shadow": "ghost",
    "shadows": "ghost",
    "night": "dark",
    "metal": "steel",
    "poisonous": "poison",
    "toxic": "poison",
    "bug": "bug",
    "insect": "bug",
    "insects": "bug",
}


def catalogue_type(token: str, types: set[str]) -> str | None:
    """The catalogue type an everyday word means, or None.

    A word that is one of the catalogue's types means itself; otherwise its
    fixture synonym or its PokeAPI synonym, whichever the catalogue has. So
    "fire" is the fixtures' ember and PokeAPI's fire.
    """
    if token in types:
        return token
    for table in (TYPE_WORDS, REAL_TYPE_WORDS):
        target = table.get(token)
        if target in types:
            return target
    return None


STOP = {
    "a",
    "an",
    "the",
    "and",
    "or",
    "of",
    "with",
    "that",
    "which",
    "who",
    "what",
    "is",
    "are",
    "do",
    "does",
    "can",
    "i",
    "me",
    "show",
    "find",
    "list",
    "all",
    "any",
    "some",
    "creature",
    "creatures",
    "pokemon",
    "type",
    "types",
    "one",
    "ones",
    "in",
    "to",
    "for",
    "it",
    "its",
    "by",
    # How people describe a look ("mouse-like", "looks like a rock"): the
    # comparison word itself matches every "-like" description in the index.
    "like",
    "looks",
    "looking",
    "similar",
    "resembles",
    "resembling",
}

_WORD = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def words(text: str) -> list[str]:
    """Lower-case words; a hyphenated word also yields its parts."""
    out: list[str] = []
    for word in _WORD.findall(text.lower()):
        out.append(word)
        if "-" in word:
            out.extend(word.split("-"))
    return out


def terms(text: str) -> list[str]:
    """Index terms: words minus stop words, with everyday type words mapped to the catalogue's types."""
    # "snake-like" keeps its part "snake"; the whole compound would share
    # "-like" letters with every other "x-like" description.
    return [TYPE_WORDS.get(w, w) for w in words(text) if w not in STOP and not w.endswith("-like")]


def edit_distance(a: str, b: str, limit: int = 3) -> int:
    """Levenshtein distance, cut off above limit."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        for j, cb in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        if min(current) > limit:
            return limit + 1
        previous = current
    return previous[-1]
