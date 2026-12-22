"""Python vs Rust on the same eval questions: answers, in-process latency, HTTP latency,
throughput and memory.

    (cd ../search-rs && cargo build --release)
    ../search-rs/target/release/pokedex-search-rs &            # PORT 5340
    uv run uvicorn pokedex_search.app:app --port 5341 &          # hashing embedder, no re-ranker
    uv run python -m pokedex_search.vs_rust --python http://127.0.0.1:5341 --rust http://127.0.0.1:5340

Writes evals/results/rust-vs-python.{json,md}. Both servers must use the built-in
hashing embedder: the Rust port has no model gateway.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from . import corpus
from .compare import percentile
from .evals import ROOT, load_cases, score
from .search import Searcher

RS = Path(__file__).resolve().parents[3] / "search-rs"
ROUNDS = 20
#: ApacheBench rounds per server; the table shows their median and range.
AB_ROUNDS = 3
#: Above this 1-minute load average, latency and throughput are flagged as measured under load.
BUSY_LOAD = 40.0


def median(values: list[float]) -> float:
    ordered = sorted(values)
    return ordered[len(ordered) // 2]


def in_process_python() -> dict:
    start = time.perf_counter()
    searcher = Searcher(corpus.load())
    build_ms = (time.perf_counter() - start) * 1000
    questions = [c.q for c in load_cases()]
    for q in questions:
        searcher.search(q, 10)
    ms = []
    for _ in range(ROUNDS):
        for q in questions:
            t = time.perf_counter()
            searcher.search(q, 10)
            ms.append((time.perf_counter() - t) * 1000)
    return {
        "index_build_ms": round(build_ms, 3),
        "p50_ms": percentile(ms, 50),
        "p99_ms": percentile(ms, 99),
        "samples": len(ms),
    }


def in_process_rust() -> dict:
    out = subprocess.run([str(RS / "target/release/bench")], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


class Remote:
    """Searcher-shaped client so the eval scorer runs unchanged against an HTTP service."""

    def __init__(self, base: str) -> None:
        self.client = httpx.Client(base_url=base, timeout=10)

    def search(self, q: str, k: int = 10):
        body = self.client.post("/search", json={"q": q, "k": k}).raise_for_status().json()
        hits = [type("Hit", (), {"name": h["name"]}) for h in body["hits"]]
        return type("Result", (), {"hits": hits})


def http_latency(base: str, questions: list[str], rounds: int = 5) -> dict:
    ms = []
    with httpx.Client(base_url=base, timeout=10) as client:
        for q in questions:
            client.post("/search", json={"q": q, "k": 10}).raise_for_status()
        for _ in range(rounds):
            for q in questions:
                t = time.perf_counter()
                client.post("/search", json={"q": q, "k": 10}).raise_for_status()
                ms.append((time.perf_counter() - t) * 1000)
    return {"p50_ms": percentile(ms, 50), "p99_ms": percentile(ms, 99), "samples": len(ms)}


#: One question with hits in both implementations, sent over a new connection per request.
AB_QUESTION = "a ghost that strikes from the shadows"


def throughput(base: str, requests: int, concurrency: int) -> float | None:
    """ApacheBench (ab), a native client, so the client is not the bottleneck; None without ab."""
    if not shutil.which("ab"):
        return None
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump({"q": AB_QUESTION, "k": 10}, f)
    out = subprocess.run(
        [
            "ab",
            "-n",
            str(requests),
            "-c",
            str(concurrency),
            "-p",
            f.name,
            "-T",
            "application/json",
            f"{base}/search",
        ],
        capture_output=True,
        text=True,
    ).stdout
    Path(f.name).unlink()
    # "Failed requests" in ab counts replies whose length differs from the first one (each
    # carries its own trace id and timings), so only connection errors and non-2xx count here.
    if "Non-2xx responses" in out or "Exceptions: 0)" not in out or "Connect: 0," not in out:
        raise RuntimeError(f"ab saw errors against {base}:\n{out}")
    return round(float(re.search(r"Requests per second:\s+([\d.]+)", out).group(1)))


def rss_mb(base: str) -> float:
    port = str(urlsplit(base).port)

    def sh(*cmd: str) -> str:
        return subprocess.run(list(cmd), capture_output=True, text=True).stdout.strip()

    pids = sh("lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-t").split()
    return round(sum(int(out) for pid in pids if (out := sh("ps", "-o", "rss=", "-p", pid))) / 1024, 1)


def _load(load) -> str:
    return " / ".join(f"{x:.2f}" for x in load)


def _rps(side: dict) -> str:
    runs = side.get("rps_runs")
    if not runs or len(runs) < 2:
        return str(side["rps"])
    return f"{side['rps']} ({min(runs)}–{max(runs)})"


def table(r: dict) -> str:
    p, s = r["python"], r["rust"]
    rows = [
        (
            "recall@5 / MRR (142 cases)",
            f"{p['recall_at_5']} / {p['mrr']}",
            f"{s['recall_at_5']} / {s['mrr']}",
        ),
        ("same top 10 as Python", "—", f"{r['same_top10']} of 142"),
        ("index build ms", p["index_build_ms"], s["index_build_ms"]),
        ("in-process p50 / p99 ms", f"{p['p50_ms']} / {p['p99_ms']}", f"{s['p50_ms']} / {s['p99_ms']}"),
        (
            "HTTP p50 / p99 ms (sequential)",
            f"{p['http']['p50_ms']} / {p['http']['p99_ms']}",
            f"{s['http']['p50_ms']} / {s['http']['p99_ms']}",
        ),
        (
            f"throughput req/s, median of {len(p.get('rps_runs') or [1])} (min–max) "
            f"(ab, {r['concurrency']} concurrent, new connection each)",
            _rps(p),
            _rps(s),
        ),
        ("server memory MB (RSS after load)", p["rss_mb"], s["rss_mb"]),
    ]
    head = (
        f"Measured by `python -m pokedex_search.vs_rust` on {r['machine']}; Python {r['python_version']} "
        f"(uvicorn, 1 worker), Rust release build (axum, tokio multi-thread). Same machine, same client, "
        f"servers on 127.0.0.1, hashing embedder, no re-ranker. Throughput: {r['requests']} requests of "
        f'"{AB_QUESTION}" with ApacheBench. Machine load average (1 / 5 / 15 min): '
        f"{_load(r['load_start'])} at the start, {_load(r['load_end'])} at the end."
        + (
            f" The 1-minute load was above {BUSY_LOAD:.0f}: the numbers are from a busy machine."
            if max(r["load_start"][0], r["load_end"][0]) > BUSY_LOAD
            else ""
        )
        + "\n\n"
    )
    lines = ["| | Python (FastAPI) | Rust (axum) |", "|---|---|---|"]
    lines += [f"| {a} | {b} | {c} |" for a, b, c in rows]
    return head + "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--python", required=True)
    ap.add_argument("--rust", required=True)
    ap.add_argument("--requests", type=int, default=10000)
    ap.add_argument("--concurrency", type=int, default=32)
    args = ap.parse_args(argv)
    cases = load_cases()
    questions = [c.q for c in cases]
    report: dict = {
        "machine": f"{platform.machine()} {platform.system()} {platform.release()}",
        "python_version": platform.python_version(),
        "requests": args.requests,
        "concurrency": args.concurrency,
        "load_start": os.getloadavg(),
    }
    golden = json.loads((ROOT / "golden" / "top10.json").read_text())
    for name, base, local in (
        ("python", args.python, in_process_python),
        ("rust", args.rust, in_process_rust),
    ):
        quality = score(Remote(base), cases)
        row = {"recall_at_5": quality["recall_at_5"], "mrr": quality["mrr"], **local()}
        row["http"] = http_latency(base, questions)
        runs = [throughput(base, args.requests, args.concurrency) for _ in range(AB_ROUNDS)]
        runs = [x for x in runs if x is not None]
        row["rps_runs"] = runs
        row["rps"] = median(runs) if runs else "not measured (no ab)"
        row["rss_mb"] = rss_mb(base)
        report[name] = row
    report["load_end"] = os.getloadavg()
    rust = Remote(args.rust)
    report["same_top10"] = sum([h.name for h in rust.search(g["q"], 10).hits] == g["names"] for g in golden)
    out = ROOT / "results"
    (out / "rust-vs-python.json").write_text(json.dumps(report, indent=1) + "\n")
    (out / "rust-vs-python.md").write_text(table(report))
    print(table(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
