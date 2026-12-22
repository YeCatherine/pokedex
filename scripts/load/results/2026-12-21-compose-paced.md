## compose stack, paced inside the rate limit (list + search)

- started: 2026-12-22T07:32:39.350Z
- target: http://127.0.0.1:8080/graphql, mode paced, 4 workers, paced at 1.5 req/s, 180 s (ran 179.3 s), ops list+search
- machine: Apple M3 Max, 14 cores, 36 GiB, darwin arm64, node v24.14.1
- load average (1 min): start 7.06, end 5.84, max sampled 9.33 (smoothed kernel figure, not CPU %)
- containers before: pokedex-verify-drops-1 0.00% 1.375MiB / 128MiB; pokedex-verify-api-1 0.00% 42.62MiB / 384MiB; pokedex-verify-web-1 0.00% 11.55MiB / 128MiB; pokedex-verify-search-1 0.10% 156.2MiB / 768MiB; pokedex-verify-catalogue-1 0.00% 16.67MiB / 96MiB
- containers after: pokedex-verify-drops-1 0.00% 1.363MiB / 128MiB; pokedex-verify-api-1 0.01% 55.11MiB / 384MiB; pokedex-verify-web-1 0.00% 12.7MiB / 128MiB; pokedex-verify-search-1 0.12% 155.6MiB / 768MiB; pokedex-verify-catalogue-1 0.00% 22.59MiB / 96MiB
- requests: 270, 1.51 req/s achieved
- pacing: max start delay 2 ms, 0 requests started more than 100 ms late

| operation | requests | ok | refused (429/budget) | failed | error rate | p50 ms | p95 ms | p99 ms | max ms |
|---|---|---|---|---|---|---|---|---|---|
| list | 135 | 135 | 0 | 0 | 0.00% | 2.5 | 10.5 | 19.4 | 19.8 |
| search | 135 | 135 | 0 | 0 | 0.00% | 5.7 | 18 | 24.2 | 34.7 |
| all | 270 | 270 | 0 | 0 | 0.00% | 5 | 17.4 | 19.9 | 34.7 |

SLO check (PASS):

| check | target | actual | result |
|---|---|---|---|
| list p95 | <= 150 ms | 10.5 ms | pass |
| list p99 | <= 400 ms | 19.4 ms | pass |
| search p95 | <= 300 ms | 18 ms | pass |
| search p99 | <= 1000 ms | 24.2 ms | pass |
| error rate | <= 0.5% | 0.00% | pass |
| refused inside the limit | 0 requests | 0 requests | pass |
