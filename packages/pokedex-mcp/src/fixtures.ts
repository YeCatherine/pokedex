/**
 * Offline fixture gateway: answers the documents the tools send (Ask,
 * Describe, PokemonDetail, CompareStats, DropsNearby) from the 30 invented
 * creatures the search service ships for offline runs. Used by the contract
 * tests, the tool-use eval and `--fixtures`, so none of them needs the stack.
 *
 * The matching is a plain word overlap, not the search service's retrieval:
 * it exists to give the tools realistic data, not to measure search.
 */
import { readFileSync } from 'node:fs';
import type { GraphQLResult } from '@pokedex/core';
import { operationName, type Gateway } from './gateway';

interface Creature {
  id: number;
  name: string;
  displayName: string;
  types: string[];
  abilities: string[];
  moves: { name: string; effect: string }[];
  stats: Record<string, number>;
  height: number;
  weight: number;
  evolvesFrom: string | null;
  evolvesTo: string[];
}

interface Looks {
  id: number;
  name: string;
  color: string;
  shape: string;
  habitat: string;
  genus: string;
  text: string;
}

const DATA = new URL('../../../services/search/data/', import.meta.url);
const readJson = <T>(file: string): T => JSON.parse(readFileSync(new URL(file, DATA), 'utf8')) as T;

export const loadFixtureCatalogue = () => ({
  creatures: readJson<Creature[]>('creatures.json'),
  looks: readJson<{ entries: Looks[] }>('visual-index.json').entries
});

const STOP = new Set([
  'a',
  'an',
  'the',
  'with',
  'and',
  'or',
  'of',
  'that',
  'is',
  'it',
  'its',
  'in',
  'on',
  'to',
  'me',
  'show',
  'find',
  'what',
  'which',
  'creature',
  'creatures',
  'pokemon',
  'one',
  'ones',
  'some'
]);

/** Lower-case content words, plural "s" dropped ("leaves" stays, "cats" is "cat"). */
export const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

const overlap = (query: string[], doc: string) => {
  const have = new Set(words(doc));
  return query.filter((w) => have.has(w));
};

const STATS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const WINDOW_S = 15 * 60;
const CATCH_RANGE_M = 40;

const ok = <T>(data: T): GraphQLResult<T> => ({ data, errors: [] });

/** A small deterministic number generator (mulberry32) for the drops. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fixtureGateway({ now = () => Date.now() }: { now?: () => number } = {}): Gateway {
  const { creatures, looks } = loadFixtureCatalogue();
  const byName = new Map(creatures.map((c) => [c.name, c]));
  const find = (key: string) => (/^\d+$/.test(key) ? creatures.find((c) => c.id === Number(key)) : byName.get(key));
  const looksOf = new Map(looks.map((l) => [l.name, l]));

  const detail = (c: Creature) => ({
    id: c.id,
    name: c.name,
    order: c.id,
    height: c.height,
    weight: c.weight,
    types: c.types,
    abilities: c.abilities,
    moves: c.moves.map((m) => m.name),
    stats: STATS.map((name) => ({ name, baseStat: c.stats[name] })),
    species: { id: c.id, name: c.name, evolutionChainId: null, names: [{ language: 'en', name: c.displayName }] }
  });

  /** The variables the tools send; each document uses some of them. */
  type Vars = {
    q: string;
    first?: number;
    filter?: { types?: string[] | null } | null;
    name: string;
    names: string[];
    lat: number;
    lng: number;
  };
  const handlers: Record<string, (v: Vars) => GraphQLResult<unknown>> = {
    Ask: ({ q, first = 10, filter }) => {
      const query = words(q);
      const types: string[] = filter?.types ?? [];
      const hits = creatures
        .filter((c) => types.every((t) => c.types.includes(t)))
        .map((c) => {
          const l = looksOf.get(c.name);
          const doc = [
            c.name,
            c.types.join(' '),
            c.abilities.join(' '),
            ...c.moves.map((m) => `${m.name} ${m.effect}`),
            l ? `${l.genus} ${l.color} ${l.habitat} ${l.text}` : ''
          ].join(' ');
          const matched = [...new Set(overlap(query, doc))];
          return { c, matched };
        })
        .filter((h) => h.matched.length > 0 || (query.length === 0 && types.length > 0))
        .sort((a, b) => b.matched.length - a.matched.length || a.c.id - b.c.id)
        .slice(0, first)
        .map(({ c, matched }) => ({
          id: c.id,
          name: c.name,
          why: [
            ...(types.length ? [`${types.join(' and ')} type`] : []),
            ...(matched.length ? [`mentions ${matched.join(', ')}`] : [])
          ]
        }));
      return ok({
        search: {
          hits,
          facets: [],
          answer: null,
          answerStatus: hits.length ? 'not-asked' : 'no-matches',
          filter: {
            types,
            move: null,
            ability: null,
            minStats: [],
            sortBy: null,
            evolvesFrom: null,
            evolvesInto: null,
            evolvesWithItem: false,
            names: []
          },
          traceId: 'fixtures'
        }
      });
    },
    Describe: ({ q, first = 10 }) => {
      const query = words(q);
      const hits = looks
        .map((l) => ({ l, n: overlap(query, `${l.color} ${l.shape} ${l.habitat} ${l.genus} ${l.text}`).length }))
        .filter((h) => h.n > 0)
        .sort((a, b) => b.n - a.n || a.l.id - b.l.id)
        .slice(0, first)
        .map(({ l, n }) => ({ id: l.id, name: l.name, score: n / Math.max(query.length, 1), description: l.text }));
      return ok({ describe: { hits, answer: null, answerStatus: 'off', source: 'fixtures', traceId: 'fixtures' } });
    },
    PokemonDetail: ({ name }) => {
      const c = find(name.toLowerCase());
      return ok({ pokemon: c ? detail(c) : null });
    },
    CompareStats: ({ names }) =>
      ok({
        pokemons: names.map((n) => {
          const c = find(n);
          return c
            ? { id: c.id, name: c.name, height: c.height, weight: c.weight, types: c.types, stats: detail(c).stats }
            : null;
        })
      }),
    DropsNearby: ({ lat, lng }) => {
      const nowS = Math.floor(now() / 1000);
      const window = Math.floor(nowS / WINDOW_S);
      const next = rng(Math.round(lat * 1000) * 31 + Math.round(lng * 1000) * 17 + window);
      const drops = Array.from({ length: 4 }, (_, i) => {
        const c = creatures[Math.floor(next() * creatures.length)];
        const distanceM = Math.round(10 + next() * 900);
        const bearing = next() * 2 * Math.PI;
        const dLat = (distanceM * Math.cos(bearing)) / 111_320;
        const dLng = (distanceM * Math.sin(bearing)) / (111_320 * Math.cos((lat * Math.PI) / 180));
        const deg = ((bearing * 180) / Math.PI + 360) % 360;
        return {
          id: `fx-${window}-${i}`,
          speciesId: c.id,
          species: c.name,
          lat: lat + dLat,
          lng: lng + dLng,
          expiresAt: (window + 1) * WINDOW_S,
          distanceM,
          direction: COMPASS[Math.round(deg / 45) % 8],
          inRange: distanceM <= CATCH_RANGE_M
        };
      }).sort((a, b) => a.distanceM - b.distanceM);
      return ok({ dropsNearby: { now: nowS, drops, traceId: 'fixtures' } });
    }
  };

  return {
    async request(document, variables) {
      const handler = handlers[operationName(document)];
      if (!handler)
        return {
          data: null,
          errors: [{ message: `fixtures cannot answer ${operationName(document) || 'this document'}` }]
        };
      return handler(variables as Vars) as never;
    }
  };
}
