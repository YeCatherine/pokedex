"""USD per million tokens, from Anthropic's published price list (as of 2026-11-03).

Only used to turn the token counts a response reports into a cost; local
models cost $0 here (hardware and electricity are not counted).
"""

from __future__ import annotations

PER_MILLION: dict[str, tuple[float, float]] = {
    # model: (input, output)
    "claude-opus-5-5": (4.00, 20.00),
    "claude-opus-5": (5.00, 25.00),
    "claude-opus-4-8": (5.00, 25.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """None when the model's price is not in the table (never guessed)."""
    price = PER_MILLION.get(model)
    if price is None:
        return None
    return round((input_tokens * price[0] + output_tokens * price[1]) / 1_000_000, 8)
