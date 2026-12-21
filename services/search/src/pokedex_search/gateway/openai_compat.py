"""OpenAI-compatible HTTP API: the one interface Ollama, llama.cpp and vLLM all serve.

Ollama          http://127.0.0.1:11434/v1
llama.cpp       llama-server --embedding ... -> http://127.0.0.1:<port>/v1
vLLM            vllm serve <model> --task embed -> http://<host>:8000/v1
"""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from dataclasses import dataclass, field

import httpx

from ..embed import normalise

#: Prefixes some embedding models were trained with (query vs document).
PREFIXES: dict[str, tuple[str, str]] = {
    "nomic-embed-text": ("search_query: ", "search_document: "),
}


class ProviderError(RuntimeError):
    """A provider failed to answer; `kind` is timeout, unavailable or malformed."""

    def __init__(self, kind: str, message: str) -> None:
        super().__init__(message)
        self.kind = kind


@dataclass
class CallStats:
    """Latency of each call and tokens the server reported, for the comparison table."""

    latencies_ms: list[float] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class OpenAICompatibleClient:
    base_url: str
    timeout_s: float = 30.0
    api_key: str | None = None
    transport: httpx.BaseTransport | None = None
    stats: CallStats = field(default_factory=CallStats)

    def __post_init__(self) -> None:
        headers = {"authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        self.http = httpx.Client(
            base_url=self.base_url.rstrip("/"),
            timeout=self.timeout_s,
            headers=headers,
            transport=self.transport,
        )

    def post(self, path: str, body: dict, timeout_s: float | None = None) -> dict:
        """One JSON call; `timeout_s` shortens this call's timeout (never past the client's own)."""
        start = time.perf_counter()
        timeout = self.timeout_s if timeout_s is None else max(0.001, min(timeout_s, self.timeout_s))
        try:
            res = self.http.post(path, json=body, timeout=timeout)
        except httpx.TimeoutException as e:
            raise ProviderError("timeout", f"{self.base_url}{path} timed out") from e
        except httpx.HTTPError as e:
            raise ProviderError("unavailable", f"{self.base_url}{path}: {e}") from e
        finally:
            self.stats.latencies_ms.append((time.perf_counter() - start) * 1000)
        if res.status_code != 200:
            detail = f"{self.base_url}{path} answered {res.status_code}: {res.text[:200]}"
            raise ProviderError("unavailable", detail)
        try:
            data = res.json()
        except ValueError as e:
            raise ProviderError("malformed", f"{self.base_url}{path} sent invalid JSON") from e
        self._count(data)
        return data

    def _count(self, data: dict) -> None:
        usage = data.get("usage") or {}
        self.stats.input_tokens += int(usage.get("prompt_tokens") or 0)
        self.stats.output_tokens += int(usage.get("completion_tokens") or 0)

    def stream(self, path: str, body: dict) -> Iterator[dict]:
        """POST with `stream: true` and yield each server-sent chunk.

        Closing the iterator (the caller stopped reading) closes the HTTP
        response, so the model server stops generating.
        """
        start = time.perf_counter()
        body = {**body, "stream": True, "stream_options": {"include_usage": True}}
        try:
            with self.http.stream("POST", path, json=body) as res:
                if res.status_code != 200:
                    res.read()
                    detail = f"{self.base_url}{path} answered {res.status_code}: {res.text[:200]}"
                    raise ProviderError("unavailable", detail)
                for line in res.iter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[len("data:") :].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except ValueError as e:
                        raise ProviderError("malformed", f"{self.base_url}{path} sent invalid JSON") from e
                    self._count(chunk)
                    yield chunk
        except httpx.TimeoutException as e:
            raise ProviderError("timeout", f"{self.base_url}{path} timed out") from e
        except httpx.HTTPError as e:
            raise ProviderError("unavailable", f"{self.base_url}{path}: {e}") from e
        finally:
            self.stats.latencies_ms.append((time.perf_counter() - start) * 1000)


@dataclass
class OpenAICompatibleEmbedder:
    """`POST /embeddings`; vectors are normalised so cosine is a dot product."""

    provider: str
    model: str
    client: OpenAICompatibleClient
    batch: int = 64

    def __post_init__(self) -> None:
        self.name = f"{self.provider}:{self.model}"
        base = self.model.split(":")[0]
        self.query_prefix, self.doc_prefix = PREFIXES.get(base, ("", ""))

    def _embed(self, texts: list[str]) -> list[list[float]]:
        out: list[list[float]] = []
        for start in range(0, len(texts), self.batch):
            chunk = texts[start : start + self.batch]
            data = self.client.post("/embeddings", {"model": self.model, "input": chunk})
            rows = sorted(data.get("data") or [], key=lambda d: d.get("index", 0))
            if len(rows) != len(chunk) or not all(isinstance(r.get("embedding"), list) for r in rows):
                raise ProviderError("malformed", f"{self.name}: expected {len(chunk)} embeddings")
            out += [normalise([float(v) for v in r["embedding"]]) for r in rows]
        return out

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self._embed([self.doc_prefix + t for t in texts])

    def embed_query(self, text: str) -> list[float]:
        return self._embed([self.query_prefix + text])[0]
