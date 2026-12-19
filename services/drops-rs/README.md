# pokedex-drops-rs: Drops nearby

Creatures from the Pokédex's own fictional catalogue appear ("drop") in small
map cells around the player for 15 minutes. The player sees a list of what is
near (name, distance, direction in words, time left), walks within 40 m and
catches one. Original mechanic; no names, maps or art from any existing game.

```bash
cargo test                      # spawn determinism, distribution, catch rules, privacy
cargo run --release             # GET /drops?lat&lng, POST /catch, GET /health on PORT (5350)
```

Environment: `DROPS_SEED` (secret; changes the whole world), `DROPS_DB`
(SQLite file, default `drops.sqlite`), `CATALOGUE_PATH` (default: the
search service's fixture catalogue), `DROPS_FIXED_NOW` (end-to-end tests only).

## Design

| Part | Choice | Why |
|---|---|---|
| Cells | H3 resolution 9 (about 0.1 km²), `h3o` crate | equal-area hexagons, cheap neighbour ring |
| Spawns | `blake2(seed, cell, window)` decides 0–3 drops, species, position inside the cell, expiry | no spawn table; every instance gives the same answer; scales horizontally; testable |
| Drop id | `<cell>-<window>-<n>` | the server regenerates the drop from its id: nothing to store, ids cannot be invented under another seed |
| Rarity | weight = 1 / (stat total / 100)² | stronger species are rarer; one function to tune |
| Nearby | own cell + ring of 6 neighbours, sorted by distance | bounded, one cheap call |
| Catch | server checks: real drop, window open, within 40 m, at most 50 m/s since the device's last catch, once per drop per device | anti-cheat on the server, not the client |
| Storage | SQLite: catches only (drop id, device hash, time, the drop's position) | the player's coordinates are never written |
| Identity | random device token in `x-device`, stored as a BLAKE2 hash | no accounts in the Pokédex |
| Logs | route, outcome, trace id and the resolution-7 cell (about 5 km²) | location is personal data; a test checks lines carry no coordinates |

Decision record: [../../docs/architecture/adr-drops-deterministic-spawns.md](../../docs/architecture/adr-drops-deterministic-spawns.md).

## Results (measured here)

| Check | Result |
|---|---|
| Determinism | 500 cells × windows give identical drops on repeat; another seed changes > 50% of cells |
| Distribution (10 000 cells) | 0/1/2/3 drops within ±2 points of 35/35/20/10%; every species within 25% (+15) of its weight; every drop inside its own cell |
| Catch rules | 5 outcomes tested; removing any one rule (range, window, once-per-device, speed) fails the tests |
| Load, `GET /drops` (ab, 20 000 requests, 50 concurrent, release build, Apple M3 Max, other work running: load average 6–8) | 25 800 req/s, p50 2 ms, p99 4 ms, 0 failures; resident memory 7.5 MB |

## Known limitations

- No per-device rate limit yet; the speed rule limits movement, not request volume.
- Spawns ignore terrain (water creatures can drop on land).
- Traces: the trace id is continued and logged; this service exports no spans.
- The React Native screen is not built yet; the web Nearby page is.
