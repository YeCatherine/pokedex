"""The provider report (evals/report.py): its maths, its gate and the table it writes."""

import importlib.util
import json
import sys

import pytest

from pokedex_search import evals

_SPEC = importlib.util.spec_from_file_location("eval_report", evals.ROOT / "report.py")
report = importlib.util.module_from_spec(_SPEC)
sys.modules["eval_report"] = report
_SPEC.loader.exec_module(report)


def test_percentile_is_nearest_rank():
    values = list(range(1, 101))  # 1..100
    assert report.percentile(values, 50) == 50
    assert report.percentile(values, 95) == 95
    assert report.percentile(values, 100) == 100
    assert report.percentile(list(reversed(values)), 95) == 95  # order does not matter


def test_percentile_of_small_samples():
    assert report.percentile([7.0], 50) == 7.0
    assert report.percentile([7.0], 95) == 7.0
    # 4 values: p50 is the 2nd, p95 the 4th (rank = ceil(p/100 * n))
    assert report.percentile([40.0, 10.0, 30.0, 20.0], 50) == 20.0
    assert report.percentile([40.0, 10.0, 30.0, 20.0], 95) == 40.0
    assert report.percentile([], 50) is None


def test_rates_and_per_query_values():
    assert report.rate(133, 142) == pytest.approx(0.937, abs=1e-3)
    assert report.rate(142, 142) == 1.0
    assert report.rate(0, 142) == 0.0
    assert report.rate(0, 0) is None  # nothing measured is not 0 %
    assert report.per_query(6177, 142) == pytest.approx(43.5, abs=0.05)
    assert report.per_query(0, 0) is None


def test_hosted_rows_are_listed_but_never_run():
    rows = report.hosted_rows()
    assert rows, "the hosted provider must appear in the table"
    assert all(r["status"] == "not run: paid" for r in rows)
    assert all(r["provider"].startswith("anthropic:") for r in rows)
    table = report.render(rows, {"load_start": (1.0, 2.0, 3.0), "load_end": (1.0, 2.0, 3.0)})
    assert "not run: paid" in table


def test_the_report_names_model_calls_and_keeps_local_paths_out():
    row = report._row("retrieval + rerank", "hashing + rerank ollama:qwen3:1.7b", llm_calls=14, llm_errors=1)
    table = report.render([row], {"load_start": (1.0, 2.0, 3.0), "load_end": (1.0, 2.0, 3.0)})
    assert "run, 14 model calls, 1 failed" in table
    assert "evals/README.md" in table
    argv = ["--embedders", "transformersjs:Xenova/all-MiniLM-L6-v2", "--json", "/home/someone/x/out.json"]
    assert report.command_line(argv) == (
        "python evals/report.py --embedders transformersjs:Xenova/all-MiniLM-L6-v2 --json out.json"
    )


def test_unreachable_server_is_reported_not_run(monkeypatch):
    # 5749 is in this service's port range and nothing listens there during tests.
    monkeypatch.setenv("OLLAMA_URL", "http://127.0.0.1:5749/v1")
    ok, why = report.available("ollama:all-minilm")
    assert not ok
    assert "not reachable" in why
    assert report.available("hashing") == (True, "")
    assert report.available("facts") == (True, "")


def test_offline_run_writes_the_table_and_passes_the_gate(tmp_path):
    out = tmp_path / "providers.md"
    data = tmp_path / "providers.json"
    assert report.main(["--offline", "--out", str(out), "--json", str(data)]) == 0
    text = out.read_text()
    assert "| retrieval | `hashing` |" in text
    assert "| answer | `facts` |" in text
    assert "not run: paid" in text
    assert "load average" in text
    rows = json.loads(data.read_text())["rows"]
    hashing = next(r for r in rows if r["provider"] == "hashing")
    assert hashing["recall_at_5"] >= 0.95 and hashing["queries"] >= 100
    assert hashing["cost_per_query_usd"] == 0.0
    facts = next(r for r in rows if r["provider"] == "facts")
    assert facts["grounded_rate"] == 1.0  # every facts answer passes the same grounding check


def test_the_table_has_p99_and_memory(tmp_path):
    out = tmp_path / "providers.md"
    data = tmp_path / "providers.json"
    assert report.main(["--offline", "--out", str(out), "--json", str(data)]) == 0
    header = next(line for line in out.read_text().splitlines() if line.startswith("| Job"))
    assert "| p50 ms | p95 ms | p99 ms |" in header
    assert "| memory MB |" in header
    rows = json.loads(data.read_text())["rows"]
    for r in rows:
        if r["status"] == "run":
            assert r["p50_ms"] <= r["p95_ms"] <= r["p99_ms"]
    hashing = next(r for r in rows if r["provider"] == "hashing")
    assert hashing["memory"] == "in-process"
    facts = next(r for r in rows if r["provider"] == "facts")
    assert facts["memory"] == "in-process"
    paid = next(r for r in rows if r["status"] == "not run: paid")
    assert paid["memory"] is None and paid["p99_ms"] is None


def test_the_cli_exits_non_zero_when_a_threshold_drops(tmp_path):
    strict = tmp_path / "thresholds.json"
    strict.write_text(json.dumps({"recall_at_5": 1.01}))
    out = tmp_path / "providers.md"
    assert report.main(["--offline", "--out", str(out), "--thresholds", str(strict)]) == 1
    assert "FAIL" in out.read_text()
