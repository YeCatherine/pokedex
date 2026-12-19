# ADR: Deterministic spawns instead of a spawn table (Drops nearby)

Status: accepted, 2026-12-19

## Context

Drops nearby shows creatures in map cells for 15 minutes and lets a player
catch one when they are within 40 m. Something has to decide what is in each
cell, the same for every player and every server instance, and the server has
to verify a catch without trusting the client.

## Options

1. **Spawn table.** A job writes drops into a database every window; reads
   query it by cell. Familiar, flexible (events, hand-placed drops), but it is
   a write-heavy job for cells nobody visits, a hot table to index and expire,
   and a consistency problem across regions.
2. **Deterministic generation.** A keyed hash of (secret seed, cell, window)
   decides the drops; the drop id encodes (cell, window, index), so the server
   regenerates any drop on demand.

## Decision

Option 2. Storage holds catches only.

## Trade-offs

- Gains: no spawn storage or job; any instance answers the same; reads cost a
  hash per cell (25 800 req/s measured on one laptop process); verification is
  regeneration, so forged ids fail; trivially testable (determinism and
  distribution tests over 10 000 cells).
- Costs: hand-placed or event drops need a second source merged in; changing
  the seed or weights changes the whole world at once (versioned seeds would
  be needed for a gradual change); the seed is a secret: anyone who has it can
  predict future spawns.
