#!/usr/bin/env node
/**
 * Writes the "describe it" visual index for the real catalogue from PokeAPI:
 *
 *   node scripts/build-visual-index.mjs [--limit 1025] [--out public/visual-index.json] [--with-text]
 *
 * By default the flavour texts are left out: they are the games' own text,
 * and the committed index keeps only PokeAPI's structured fields (colour,
 * shape, habitat, genus, size). --with-text adds them for a local build.
 *
 * Reads pokemon-species/{id} (color, shape, habitat, genus, flavour text) and
 * pokemon/{id} (height, weight), 8 requests at a time, and writes one JSON
 * file the app loads lazily on the Describe page. Run again to refresh.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { entryFrom } = require('./visualIndex.cjs');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const API = arg('api', 'https://pokeapi.co/api/v2/');
const LIMIT = Number(arg('limit', '1025'));
const OUT = path.resolve(arg('out', 'public/visual-index.json'));
const WITH_TEXT = process.argv.includes('--with-text');

const get = async (url, tries = 3) => {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'pokedex-visual-index' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.json();
    } catch (error) {
      if (i >= tries) throw error;
      await new Promise((r) => setTimeout(r, 500 * i));
    }
  }
};

const ids = Array.from({ length: LIMIT }, (_, i) => i + 1);
const entries = [];
let next = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const [species, pokemon] = await Promise.all([get(`${API}pokemon-species/${id}/`), get(`${API}pokemon/${id}/`)]);
      const entry = entryFrom(species, pokemon);
      if (entry) entries.push(WITH_TEXT ? entry : { ...entry, text: '' });
    }
  })
);
entries.sort((a, b) => a.id - b.id);
const index = { version: 1, source: `${new URL(API).host} ${new Date().toISOString().slice(0, 10)}`, entries };
fs.writeFileSync(OUT, JSON.stringify(index));
console.log(`${entries.length} entries -> ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KiB)`);
