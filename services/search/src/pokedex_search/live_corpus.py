"""Builds the real-catalogue search corpus from PokeAPI, in the shape of data/creatures.json.

    uv run python -m pokedex_search.live_corpus [--limit 1025] [--out data/pokeapi-corpus.json]

The fixture corpus (data/creatures.json) stays the default: tests, evals and
`pnpm dev:offline` use it. `pnpm dev` (live PokeAPI) points SEARCH_CORPUS at the
file this writes, so Find, Ask, Agent and Drops nearby answer about the real
species. It keeps PokeAPI's structured fields and its own short move effects;
the games' flavour text is left out, as in the committed visual index.

Reads pokemon-species/{id}, pokemon/{id}, move/{name} (once per move) and
evolution-chain/{id} (once per chain, for the items that evolve a species),
8 requests at a time. Run again to refresh.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from datetime import date
from pathlib import Path
from typing import Any

import httpx

API = "https://pokeapi.co/api/v2/"
OUT = Path(__file__).resolve().parents[2] / "data" / "pokeapi-corpus.json"
MOVES_PER_CREATURE = 6


def _english(entries: list[dict[str, Any]] | None, key: str) -> str:
    for e in entries or []:
        if (e.get("language") or {}).get("name") == "en":
            return " ".join(str(e.get(key) or "").split())
    return ""


def level_up_moves(pokemon: dict[str, Any], keep: int = MOVES_PER_CREATURE) -> list[str]:
    """The last `keep` moves learned by level-up in the newest version group the species has.

    Late level-up moves are the ones a species is known for, and one version
    group keeps the list consistent.
    """
    learned: dict[str, list[tuple[int, str]]] = {}
    order: dict[str, int] = {}
    for m in pokemon.get("moves") or []:
        for d in m.get("version_group_details") or []:
            if (d.get("move_learn_method") or {}).get("name") != "level-up":
                continue
            group = (d.get("version_group") or {}).get("url", "")
            gid = int(group.rstrip("/").rsplit("/", 1)[-1]) if group else 0
            order[group] = gid
            learned.setdefault(group, []).append((int(d.get("level_learned_at") or 0), m["move"]["name"]))
    if not learned:
        return []
    newest = max(learned, key=lambda g: order[g])
    names: list[str] = []
    for _, name in sorted(learned[newest]):
        if name not in names:
            names.append(name)
    return names[-keep:]


def move_from(move: dict[str, Any] | None, name: str) -> dict[str, Any]:
    if not move:
        return {"name": name, "power": 0, "type": "", "damageClass": "", "effect": ""}
    effect = _english(move.get("effect_entries"), "short_effect")
    chance = move.get("effect_chance")
    effect = effect.replace("$effect_chance", str(chance)) if chance is not None else effect
    return {
        "name": name,
        "power": int(move.get("power") or 0),
        "type": (move.get("type") or {}).get("name", ""),
        "damageClass": (move.get("damage_class") or {}).get("name", ""),
        "effect": effect,
    }


def creature_from(
    species: dict[str, Any], pokemon: dict[str, Any], moves: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    """One corpus entry (the creatures.json shape) from PokeAPI resources; evolvesTo is filled later."""
    return {
        "id": pokemon["id"],
        "name": species["name"],
        "displayName": _english(species.get("names"), "name") or species["name"].title(),
        "types": [t["type"]["name"] for t in sorted(pokemon.get("types") or [], key=lambda t: t["slot"])],
        "abilities": [
            a["ability"]["name"] for a in sorted(pokemon.get("abilities") or [], key=lambda a: a["slot"])
        ],
        "moves": [move_from(moves.get(n), n) for n in level_up_moves(pokemon)],
        "stats": {s["stat"]["name"]: int(s["base_stat"]) for s in pokemon.get("stats") or []},
        "height": int(pokemon.get("height") or 0),
        "weight": int(pokemon.get("weight") or 0),
        "evolvesFrom": (species.get("evolves_from_species") or {}).get("name"),
        "evolvesTo": [],
        "evolution": None,
        # What the species is called and looks like ("Mouse", yellow, quadruped):
        # the words people search with that names, types and moves do not carry.
        "genus": _english(species.get("genera"), "genus").removesuffix(" Pokémon") or None,
        "color": (species.get("color") or {}).get("name"),
        "shape": (species.get("shape") or {}).get("name"),
        "habitat": (species.get("habitat") or {}).get("name"),
    }


LOOKS = ("genus", "color", "shape", "habitat")


def enrich(creatures: list[dict[str, Any]], visual_index: dict[str, Any]) -> list[dict[str, Any]]:
    """Fill genus, colour, shape and habitat from the web app's visual index (same species, no network)."""
    by_name = {e["name"]: e for e in visual_index.get("entries", [])}
    for c in creatures:
        seen = by_name.get(c["name"], {})
        for key in LOOKS:
            c[key] = c.get(key) or seen.get(key) or None
    return creatures


def evolution_items(chain: dict[str, Any] | None) -> dict[str, str]:
    """Species name -> the item that evolves it (use-item triggers), from one evolution chain."""
    found: dict[str, str] = {}

    def walk(link: dict[str, Any]) -> None:
        for nxt in link.get("evolves_to") or []:
            for d in nxt.get("evolution_details") or []:
                item = (d.get("item") or {}).get("name")
                if item and (d.get("trigger") or {}).get("name") == "use-item":
                    found.setdefault(nxt["species"]["name"], item)
            walk(nxt)

    if chain and chain.get("chain"):
        walk(chain["chain"])
    return found


def link_evolutions(creatures: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Fills evolvesTo from every entry's evolvesFrom, in id order."""
    by_name = {c["name"]: c for c in creatures}
    for c in sorted(creatures, key=lambda c: c["id"]):
        parent = by_name.get(c["evolvesFrom"] or "")
        if parent is not None and c["name"] not in parent["evolvesTo"]:
            parent["evolvesTo"].append(c["name"])
    return creatures


async def _get(client: httpx.AsyncClient, url: str, tries: int = 3) -> dict[str, Any] | None:
    for attempt in range(1, tries + 1):
        try:
            res = await client.get(url)
            if res.status_code == 404:
                return None
            res.raise_for_status()
            return res.json()
        except httpx.HTTPError:
            if attempt == tries:
                raise
            await asyncio.sleep(0.5 * attempt)
    return None


async def build(api: str = API, limit: int = 1025, workers: int = 8) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "pokedex-search-corpus"}) as client:
        gate = asyncio.Semaphore(workers)

        async def get(url: str) -> dict[str, Any] | None:
            async with gate:
                return await _get(client, url)

        async def pair(i: int) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
            return await asyncio.gather(get(f"{api}pokemon-species/{i}/"), get(f"{api}pokemon/{i}/"))

        pairs = [p for p in await asyncio.gather(*(pair(i) for i in range(1, limit + 1))) if p[0] and p[1]]
        wanted = sorted({n for _, pokemon in pairs for n in level_up_moves(pokemon)})
        fetched = await asyncio.gather(*(get(f"{api}move/{n}/") for n in wanted))
        moves = {n: m for n, m in zip(wanted, fetched, strict=True) if m}
        chain_urls = sorted({(s.get("evolution_chain") or {}).get("url") for s, _ in pairs} - {None})
        items: dict[str, str] = {}
        for chain in await asyncio.gather(*(get(u) for u in chain_urls)):
            items.update(evolution_items(chain))
    creatures = [creature_from(s, p, moves) for s, p in pairs]
    for c in creatures:
        if c["name"] in items:
            c["evolution"] = {"item": items[c["name"]]}
    return link_evolutions(creatures)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", default=API)
    parser.add_argument("--limit", type=int, default=1025)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument(
        "--enrich-from",
        type=Path,
        help="visual-index.json: add genus/colour/shape/habitat to the existing --out file, no network",
    )
    args = parser.parse_args(argv)
    if args.enrich_from:
        creatures = enrich(json.loads(args.out.read_text()), json.loads(args.enrich_from.read_text()))
        args.out.write_text(json.dumps(creatures, separators=(",", ":")) + "\n")
        print(f"{len(creatures)} creatures enriched from {args.enrich_from} -> {args.out}")
        return
    creatures = asyncio.run(build(args.api, args.limit))
    args.out.write_text(json.dumps(creatures, separators=(",", ":")) + "\n")
    size = args.out.stat().st_size / 1024
    print(f"{len(creatures)} creatures ({args.api}, {date.today()}) -> {args.out} ({size:.0f} KiB)")


if __name__ == "__main__":
    main()
