## capacity: gateway process on the host, fixture catalogue upstream, limits raised, search off (not the compose stack)

- started: 2026-12-22T07:38:25.101Z
- target: http://127.0.0.1:7304/graphql, mode capacity, 8 workers, 20 s (ran 20 s), ops list
- machine: Apple M3 Max, 14 cores, 36 GiB, darwin arm64, node v24.14.1
- load average (1 min): start 10.40, end 11.30, max sampled 11.59 (smoothed kernel figure, not CPU %)
- requests: 61330, 3065.42 req/s achieved

| operation | requests | ok | refused (429/budget) | failed | error rate | p50 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|---|---|---|---|---|
| list | 61330 | 61330 | 0 | 0 | 0.00% | 2.1 | 5.5 | 7.7 | 63.6 |
| all | 61330 | 61330 | 0 | 0 | 0.00% | 2.1 | 5.5 | 7.7 | 63.6 |

No SLO check in capacity mode.
