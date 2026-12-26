"""LLM re-ranking: one contract, a hosted provider (Claude, official SDK) and OpenAI-compatible local ones.

The model only orders the candidates it is given: the answer is constrained by
a JSON schema whose items are the candidate names, and anything else it says
is dropped. Every call reports tokens, cost and latency for the trace.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Protocol

import anthropic

from .openai_compat import OpenAICompatibleClient, ProviderError
from .prices import cost_usd

SYSTEM = (
    "You rank creatures from a fictional catalogue by how well each one answers a question. "
    "Judge only from the descriptions given; do not use outside knowledge. "
    "Return every candidate name exactly once, best match first."
)


@dataclass
class Candidate:
    name: str
    text: str


@dataclass
class RerankResult:
    order: list[str]
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cost_usd: float | None
    latency_ms: float


class Reranker(Protocol):
    name: str
    provider: str
    model: str

    def rerank(self, question: str, candidates: list[Candidate]) -> RerankResult: ...


def schema(names: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {"ranking": {"type": "array", "items": {"type": "string", "enum": names}}},
        "required": ["ranking"],
        "additionalProperties": False,
    }


def prompt(question: str, candidates: list[Candidate]) -> str:
    lines = [f"{i}. {c.name}: {c.text}" for i, c in enumerate(candidates, 1)]
    return f"Question: {question}\n\nCandidates:\n" + "\n".join(lines)


def keep_known(answer: str, names: list[str]) -> list[str]:
    """The model's order, limited to known names without repeats; names it left out keep their order."""
    try:
        ranking = json.loads(answer).get("ranking", [])
    except (ValueError, AttributeError) as e:
        raise ProviderError("malformed", "the model did not answer with the ranking JSON") from e
    order: list[str] = []
    for name in ranking if isinstance(ranking, list) else []:
        if name in names and name not in order:
            order.append(name)
    return order + [n for n in names if n not in order]


def chat_body(provider: str, model: str, question: str, candidates: list[Candidate]) -> dict:
    """The `POST /chat/completions` body for an OpenAI-compatible server (the desktop app sends the same)."""
    names = [c.name for c in candidates]
    body: dict = {
        "model": model,
        "temperature": 0,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt(question, candidates)},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "ranking", "strict": True, "schema": schema(names)},
        },
    }
    if provider == "ollama":
        body["reasoning_effort"] = "none"  # thinking models answer directly
    return body


@dataclass
class OpenAICompatibleReranker:
    provider: str
    model: str
    client: OpenAICompatibleClient

    def __post_init__(self) -> None:
        self.name = f"{self.provider}:{self.model}"

    def rerank(self, question: str, candidates: list[Candidate]) -> RerankResult:
        names = [c.name for c in candidates]
        body = chat_body(self.provider, self.model, question, candidates)
        before = (self.client.stats.input_tokens, self.client.stats.output_tokens)
        start = time.perf_counter()
        data = self.client.post("/chat/completions", body)
        latency = (time.perf_counter() - start) * 1000
        try:
            answer = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as e:
            raise ProviderError("malformed", f"{self.name}: no message in the answer") from e
        return RerankResult(
            order=keep_known(answer, names),
            provider=self.provider,
            model=self.model,
            input_tokens=self.client.stats.input_tokens - before[0],
            output_tokens=self.client.stats.output_tokens - before[1],
            cost_usd=0.0,
            latency_ms=round(latency, 2),
        )


@dataclass
class ClaudeReranker:
    """Claude API through the official SDK. Low effort: ordering a short list is a small task.

    Server-side fallback is on: if the model declines, the API retries on a
    fallback model it picks; the cost uses the model that actually answered.
    """

    client: anthropic.Anthropic
    model: str = "claude-opus-5-5"

    def __post_init__(self) -> None:
        self.provider = "anthropic"
        self.name = f"anthropic:{self.model}"

    def rerank(self, question: str, candidates: list[Candidate]) -> RerankResult:
        names = [c.name for c in candidates]
        start = time.perf_counter()
        try:
            response = self.client.beta.messages.create(
                model=self.model,
                max_tokens=1024,
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                system=SYSTEM,
                messages=[{"role": "user", "content": prompt(question, candidates)}],
                output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema(names)}},
            )
        except anthropic.APITimeoutError as e:
            raise ProviderError("timeout", f"{self.name} timed out") from e
        except anthropic.RateLimitError as e:
            raise ProviderError("rate_limited", f"{self.name} is rate limited") from e
        except anthropic.APIStatusError as e:
            raise ProviderError("unavailable", f"{self.name} answered {e.status_code}") from e
        except anthropic.APIConnectionError as e:
            raise ProviderError("unavailable", f"{self.name} cannot be reached") from e
        latency = (time.perf_counter() - start) * 1000
        if response.stop_reason == "refusal":
            raise ProviderError("refused", f"{self.name} declined to rank")
        text = next((b.text for b in response.content if b.type == "text"), None)
        if text is None:
            raise ProviderError("malformed", f"{self.name}: no text block in the answer")
        usage = response.usage
        return RerankResult(
            order=keep_known(text, names),
            provider=self.provider,
            model=response.model,
            input_tokens=usage.input_tokens,
            output_tokens=usage.output_tokens,
            cost_usd=cost_usd(response.model, usage.input_tokens, usage.output_tokens),
            latency_ms=round(latency, 2),
        )
