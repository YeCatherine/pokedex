"""The Python vs Rust report (pokedex_search.vs_rust): the table states the load it ran under."""

from pokedex_search import vs_rust


def _report(load_start, load_end):
    side = {
        "recall_at_5": 0.97,
        "mrr": 0.97,
        "index_build_ms": 5.0,
        "p50_ms": 0.5,
        "p99_ms": 0.9,
        "http": {"p50_ms": 1.2, "p99_ms": 2.0},
        "rps": 1000,
        "rps_runs": [900, 1000, 1200],
        "rss_mb": 200.0,
    }
    return {
        "machine": "arm64 Test",
        "python_version": "3.13",
        "requests": 10000,
        "concurrency": 32,
        "load_start": load_start,
        "load_end": load_end,
        "python": side,
        "rust": {**side, "rps": 5000, "rps_runs": [4000, 5000, 6000]},
        "same_top10": 142,
    }


def test_a_quiet_run_does_not_claim_a_busy_machine():
    text = vs_rust.table(_report((4.3, 10.5, 19.4), (6.1, 9.9, 18.0)))
    assert "above 40" not in text
    assert "4.30 / 10.50 / 19.40 at the start" in text
    assert "6.10 / 9.90 / 18.00 at the end" in text


def test_a_busy_run_is_flagged():
    text = vs_rust.table(_report((23.0, 70.0, 80.0), (106.0, 140.0, 120.0)))
    assert "above 40" in text


def test_throughput_is_the_median_of_the_rounds_with_its_range():
    text = vs_rust.table(_report((1.0, 1.0, 1.0), (1.0, 1.0, 1.0)))
    assert "| 1000 (900–1200) | 5000 (4000–6000) |" in text
    assert vs_rust.median([900, 1200, 1000]) == 1000
