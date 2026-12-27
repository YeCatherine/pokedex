"""Answers of this implementation for every eval question: the parity targets for other ports.

uv run python -m pokedex_search.golden

writes
  evals/golden/top10.json       top 10 and parsed filter per question (retrieval)
  evals/golden/top10-real.json  the same for the visual questions about real species, over the real catalogue
  evals/golden/decisions.json   the decision model's intent, confidence and probabilities per question
  evals/golden/rerank.json      the re-rank request a local model gets for each question routed to it
  data/decision-model.json      the decision model's trained weights, which the Rust port runs
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from . import corpus
from .evals import ROOT, load_cases
from .gateway.decision import DecisionModel
from .gateway.rerank import Candidate, chat_body
from .search import Searcher

DATA = ROOT.parent / "data"
MODEL_PATH = DATA / "decision-model.json"
REAL_CORPUS = DATA / "pokeapi-corpus.json"
REAL_QUESTIONS = ROOT / "visual_real.jsonl"
#: The local model the desktop app asks by default; the request body names it.
RERANK_PROVIDER, RERANK_MODEL = "ollama", "qwen3:1.7b"


def top10(searcher: Searcher, questions: list[str]) -> list[dict]:
    rows = []
    for q in questions:
        result = searcher.search(q, 10)
        names = [h.name for h in result.hits]
        rows.append({"q": q, "names": names, "parsed": result.parsed.model_dump()})
    return rows


def real_questions() -> list[str]:
    return [json.loads(line)["q"] for line in REAL_QUESTIONS.read_text().splitlines() if line.strip()]


def decisions(model: DecisionModel) -> list[dict]:
    rows = []
    for case in load_cases():
        d = model.decide(case.q)
        rows.append(
            {
                "q": case.q,
                "kind": case.kind,
                "intent": d.intent,
                "confidence": d.confidence,
                "probabilities": model.probabilities(case.q),
            }
        )
    return rows


def rerank_requests(searcher: Searcher, model: DecisionModel) -> list[dict]:
    """The body sent for each question the search would re-rank (describe, unsorted, two hits or more)."""
    by_name = {c.name: c for c in searcher.catalogue}
    rows = []
    for case in load_cases():
        result = searcher.search(case.q, searcher.rerank_top)
        if not model.decide(case.q).needs_llm or result.parsed.sort_by or len(result.hits) < 2:
            continue
        candidates = [Candidate(h.name, by_name[h.name].text()) for h in result.hits]
        rows.append({"q": case.q, "body": chat_body(RERANK_PROVIDER, RERANK_MODEL, case.q, candidates)})
    return rows


def write(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1) + "\n")


def model_json(export: dict) -> str:
    """The weights with one feature per line, so a retrain reads as a diff of the n-grams that moved."""
    head = {k: v for k, v in export.items() if k != "features"}
    lines = [f" {json.dumps(k)}: {json.dumps(v)}," for k, v in head.items()]
    grams = [f"  {json.dumps(g)}: {json.dumps(w)}" for g, w in export["features"].items()]
    return "{\n" + "\n".join(lines) + '\n "features": {\n' + ",\n".join(grams) + "\n }\n}\n"


def main() -> int:
    catalogue = corpus.load()
    searcher = Searcher(catalogue)
    model = DecisionModel(catalogue)
    outputs = {
        ROOT / "golden" / "top10.json": top10(searcher, [c.q for c in load_cases()]),
        ROOT / "golden" / "top10-real.json": top10(Searcher(corpus.load(REAL_CORPUS)), real_questions()),
        ROOT / "golden" / "decisions.json": decisions(model),
        ROOT / "golden" / "rerank.json": rerank_requests(searcher, model),
    }
    for path, rows in outputs.items():
        write(path, rows)
        print(f"{len(rows)} rows -> {path}")
    export = model.export()
    MODEL_PATH.write_text(model_json(export))
    print(f"{len(export['features'])} features -> {MODEL_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
