## compose stack, one client far over the rate limit (list + search)

- started: 2026-12-22T07:36:51.811Z
- target: http://127.0.0.1:8080/graphql, mode overload, 16 workers, 15 s (ran 15 s), ops list+search
- machine: Apple M3 Max, 14 cores, 36 GiB, darwin arm64, node v24.14.1
- load average (1 min): start 9.62, end 9.45, max sampled 9.73 (smoothed kernel figure, not CPU %)
- containers before: pokedex-verify-drops-1 0.00% 1.414MiB / 128MiB; pokedex-verify-api-1 0.00% 47.91MiB / 384MiB; pokedex-verify-web-1 0.86% 13.23MiB / 128MiB; pokedex-verify-search-1 0.13% 159MiB / 768MiB; pokedex-verify-catalogue-1 0.00% 16.32MiB / 96MiB
- containers after: pokedex-verify-drops-1 0.00% 1.414MiB / 128MiB; pokedex-verify-api-1 0.01% 56.03MiB / 384MiB; pokedex-verify-web-1 0.00% 14.44MiB / 128MiB; pokedex-verify-search-1 0.12% 161.9MiB / 768MiB; pokedex-verify-catalogue-1 0.00% 15.61MiB / 96MiB
- requests: 22288, 1481.87 req/s achieved

| operation | requests | ok | refused (429/budget) | failed | error rate | p50 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|---|---|---|---|---|
| list | 11144 | 60 | 11084 | 0 | 0.00% | 8.4 | 27.6 | 42.1 | 42.1 |
| search | 11144 | 60 | 11084 | 0 | 0.00% | 59.5 | 137.4 | 137.8 | 137.8 |
| all | 22288 | 120 | 22168 | 0 | 0.00% | 15.9 | 118.6 | 137.5 | 137.8 |

Refused responses: 22168, latency p50 3 ms, p95 81.8 ms, max 105.2 ms.

Reasons: http-429 x22168

SLO check (PASS):

| check | target | actual | result |
|---|---|---|---|
| failed requests while shedding | 0 requests | 0 requests | pass |
| requests refused | >= 1 request | 22168 requests | pass |
| refusal p95 | <= 100 ms | 81.8 ms | pass |
