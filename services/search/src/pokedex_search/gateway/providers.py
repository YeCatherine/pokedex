"""Build a provider from one string, e.g. `ollama:nomic-embed-text`.

hashing                              built-in, no model
ollama:<model>                       OLLAMA_URL (default http://127.0.0.1:11434/v1)
llamacpp:<model>                     LLAMACPP_URL (default http://127.0.0.1:5320/v1)
vllm:<model>                         VLLM_URL (default http://127.0.0.1:8000/v1), VLLM_API_KEY
transformersjs:<model>               TRANSFORMERSJS_URL (default http://127.0.0.1:5330/v1)
"""

from __future__ import annotations

import os

import anthropic

from ..embed import Embedder, HashingEmbedder
from .openai_compat import OpenAICompatibleClient, OpenAICompatibleEmbedder
from .rerank import ClaudeReranker, OpenAICompatibleReranker, Reranker

DEFAULT_URLS = {
    "ollama": ("OLLAMA_URL", "http://127.0.0.1:11434/v1"),
    "llamacpp": ("LLAMACPP_URL", "http://127.0.0.1:5320/v1"),
    "vllm": ("VLLM_URL", "http://127.0.0.1:8000/v1"),
    # Transformers.js (services/search/inbrowser): the in-browser model, served from Node.
    "transformersjs": ("TRANSFORMERSJS_URL", "http://127.0.0.1:5330/v1"),
}


def client_for(provider: str, env: dict[str, str] | None = None, **kwargs) -> OpenAICompatibleClient:
    env = os.environ if env is None else env
    if provider not in DEFAULT_URLS:
        raise ValueError(f"unknown provider {provider!r}; expected one of {', '.join(DEFAULT_URLS)}")
    var, default = DEFAULT_URLS[provider]
    api_key = env.get("VLLM_API_KEY") if provider == "vllm" else None
    return OpenAICompatibleClient(env.get(var) or default, api_key=api_key, **kwargs)


def embedder_from_spec(spec: str, env: dict[str, str] | None = None, **kwargs) -> Embedder:
    if spec in ("", "hashing"):
        return HashingEmbedder()
    provider, _, model = spec.partition(":")
    if not model:
        raise ValueError(f"{spec!r}: expected <provider>:<model>")
    return OpenAICompatibleEmbedder(provider, model, client_for(provider, env, **kwargs))


def reranker_from_spec(spec: str, env: dict[str, str] | None = None, **kwargs) -> Reranker | None:
    """`ollama:qwen3:1.7b`, `llamacpp:<model>`, `vllm:<model>` or `anthropic:claude-opus-5-5`; empty: none.

    The Anthropic client takes its credentials from the environment
    (ANTHROPIC_API_KEY or an `ant auth login` profile).
    """
    if not spec:
        return None
    provider, _, model = spec.partition(":")
    if not model:
        raise ValueError(f"{spec!r}: expected <provider>:<model>")
    if provider == "anthropic":
        return ClaudeReranker(kwargs.pop("anthropic_client", None) or anthropic.Anthropic(), model)
    return OpenAICompatibleReranker(provider, model, client_for(provider, env, **kwargs))
