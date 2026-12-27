# Search time by catalogue size

Measured on 2026-12-27 by `python evals/catalogue_size.py`: arm64 Darwin, Python 3.13.18, in process, hashing embedder, no model. Index is the median of 7 builds; queries are the 142 eval questions, 3 rounds after a warm-up. The questions were written for the 30 offline creatures, so this measures time, not quality. 1-minute load average 4.20 at the start, 4.18 at the end.

| Creatures | Index ms | Query p50 ms | Query p99 ms |
|---|---|---|---|
| 30 | 5.9 | 0.71 | 1.03 |
| 1,025 | 389.1 | 23.54 | 37.21 |
