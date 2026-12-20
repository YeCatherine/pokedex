"""Agent mode: questions answered by a bounded loop of typed catalogue tools (see loop.py)."""

from __future__ import annotations

import os

from ..corpus import Creature
from ..gateway.providers import client_for
from ..search import Searcher
from .guard import Guard
from .loop import Agent, AgentLimits
from .planner import ModelPlanner, RulesPlanner
from .tools import TOOL_NAMES, Toolbox, ToolError, ToolResult

__all__ = [
    "TOOL_NAMES",
    "Agent",
    "AgentLimits",
    "Guard",
    "ModelPlanner",
    "RulesPlanner",
    "ToolError",
    "ToolResult",
    "Toolbox",
    "agent_from_env",
]


def _int(env, name: str, default: int) -> int:
    raw = env.get(name, "").strip()
    return int(raw) if raw else default


def agent_from_env(catalogue: list[Creature], searcher: Searcher, env=None) -> Agent:
    """AGENT_LLM (e.g. ollama:qwen3:1.7b) lets a local model pick the tool calls; else the rules do.

    AGENT_MAX_STEPS, AGENT_MAX_TIME_MS and AGENT_MAX_TOKENS set the bounds.
    """
    env = os.environ if env is None else env
    defaults = AgentLimits()
    limits = AgentLimits(
        max_steps=_int(env, "AGENT_MAX_STEPS", defaults.max_steps),
        max_time_ms=_int(env, "AGENT_MAX_TIME_MS", defaults.max_time_ms),
        max_tokens=_int(env, "AGENT_MAX_TOKENS", defaults.max_tokens),
    )
    model = None
    spec = env.get("AGENT_LLM", "").strip()
    if spec:
        provider, _, name = spec.partition(":")
        # One model call may not outlast the whole run.
        client = client_for(provider, env, timeout_s=max(1.0, limits.max_time_ms / 1000))
        model = ModelPlanner(provider, name, client)
    return Agent(catalogue, searcher, model=model, limits=limits)
