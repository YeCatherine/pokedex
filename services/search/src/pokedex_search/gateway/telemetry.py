"""One set of OpenTelemetry attributes for every model call.

Follows the OpenTelemetry GenAI semantic conventions (gen_ai.*) and adds two
fields of this project's own: latency as the caller measured it, and cost.
Local models (Ollama, llama.cpp, vLLM, Transformers.js) cost $0 here: the
hardware is not billed per token. A hosted model without a published price
gets no cost attribute rather than a guess.
"""

from __future__ import annotations

from opentelemetry.trace import Span, Status, StatusCode

from .prices import cost_usd

#: True when a model was asked but its output was not served (facts, retrieval order or rules instead).
FALLBACK = "pokedex.fallback"

LOCAL_PROVIDERS = frozenset({"ollama", "llamacpp", "vllm", "transformersjs"})


def call_cost(provider: str, model: str, input_tokens: int, output_tokens: int) -> float | None:
    if provider in LOCAL_PROVIDERS:
        return 0.0
    return cost_usd(model, input_tokens, output_tokens)


def start_model_call(span: Span, provider: str, request_model: str, operation: str = "chat") -> None:
    """What is known before the call: set first, so a failed call still says what it called."""
    span.set_attribute("gen_ai.operation.name", operation)
    span.set_attribute("gen_ai.provider.name", provider)
    span.set_attribute("gen_ai.request.model", request_model)
    span.set_attribute(FALLBACK, False)


def fell_back(span: Span) -> None:
    """The model answered, but its output was not used (it failed the grounding check)."""
    span.set_attribute(FALLBACK, True)


def failed_model_call(span: Span, kind: str, error: BaseException | None = None) -> None:
    """The call itself failed (timeout, unavailable, malformed, ...): an error and a fallback."""
    span.set_attribute("error.type", kind)
    span.set_attribute(FALLBACK, True)
    if error is not None:
        span.record_exception(error)
    span.set_status(Status(StatusCode.ERROR, kind))


def finish_model_call(
    span: Span,
    *,
    provider: str,
    response_model: str,
    input_tokens: int,
    output_tokens: int,
    latency_ms: float,
    cost: float | None = None,
) -> None:
    """What the answer reported. `cost` overrides the table (a hosted reply may name its own model)."""
    span.set_attribute("gen_ai.response.model", response_model)
    span.set_attribute("gen_ai.usage.input_tokens", input_tokens)
    span.set_attribute("gen_ai.usage.output_tokens", output_tokens)
    span.set_attribute("pokedex.llm.latency_ms", round(latency_ms, 2))
    if cost is None:
        cost = call_cost(provider, response_model, input_tokens, output_tokens)
    if cost is not None:
        span.set_attribute("pokedex.llm.cost_usd", cost)
