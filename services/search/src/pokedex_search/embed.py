"""Embedders: one small interface so a local or hosted model can replace the default.

The default, HashingEmbedder, needs no model download and is deterministic:
word and character-trigram features hashed into a fixed-size vector. It
catches spelling variants and shared word parts that exact-term search
misses. Model-backed embedders (phase 2) implement the same Protocol.
"""

from __future__ import annotations

import hashlib
import math
from typing import Protocol

from .text import terms


class Embedder(Protocol):
    """Documents and queries are embedded separately: some models expect a different prefix for each."""

    name: str

    def embed(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


def _bucket(feature: str, dim: int) -> tuple[int, float]:
    digest = hashlib.blake2b(feature.encode(), digest_size=8).digest()
    value = int.from_bytes(digest, "big")
    return value % dim, 1.0 if (value >> 63) & 1 else -1.0


class HashingEmbedder:
    name = "hashing-trigram-512"

    def __init__(self, dim: int = 512) -> None:
        self.dim = dim

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._one(text)

    def _one(self, text: str) -> list[float]:
        vector = [0.0] * self.dim
        for term in terms(text):
            features = [f"w:{term}"]
            padded = f"#{term}#"
            features += [f"c:{padded[i : i + 3]}" for i in range(len(padded) - 2)]
            for feature in features:
                index, sign = _bucket(feature, self.dim)
                vector[index] += sign * (2.0 if feature.startswith("w:") else 1.0)
        norm = math.sqrt(sum(v * v for v in vector)) or 1.0
        return [v / norm for v in vector]


def normalise(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vector)) or 1.0
    return [v / norm for v in vector]


def cosine(a: list[float], b: list[float]) -> float:
    """Dot product; every embedder returns unit vectors."""
    return sum(x * y for x, y in zip(a, b, strict=True))
