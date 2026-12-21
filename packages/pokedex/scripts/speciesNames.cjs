#!/usr/bin/env node
/**
 * Creature names in the app's UI languages, as one small JSON file the web
 * app loads on demand (public/species-names.json, see src/i18n/speciesNames.ts).
 *
 *   node scripts/speciesNames.cjs              live PokeAPI -> public/species-names.json
 *   node scripts/speciesNames.cjs --fixtures   the offline fixture catalogue -> stdout
 *
 * Options: --out <file>, --count <n> (default 1025 species), --base <url>.
 *
 * The live mode reads pokemon-species/<id> for every species, at most 8
 * requests at a time, retrying failures with a growing pause. It is an
 * explicit, occasional step; the result is committed.
 *
 * Shape (version 1): { version, source, languages: [...], names: { "<id>": [name per language] } }.
 * A language PokeAPI has no name for gets the English name, so every row is complete.
 * The fixture server (e2e/fixtures/server.js) serves fixtureNames() at the same URL.
 */
const fs = require('fs');
const path = require('path');

/** UI languages, in the order of each row. Keep in step with src/i18n/languages.ts. */
const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans'];
/** PokeAPI language codes to try for each UI language, first hit wins. */
const SOURCES = { ja: ['ja', 'ja-hrkt', 'ja-Hrkt'], 'zh-Hans': ['zh-hans', 'zh-Hans'] };

/** One row: the species' name in each of LANGUAGES, English where PokeAPI has none. */
function namesFrom(species) {
  const byCode = new Map((species.names || []).map((n) => [n.language && n.language.name, n.name]));
  const english = byCode.get('en') || species.name;
  return LANGUAGES.map((lang) => {
    const code = (SOURCES[lang] || [lang]).find((c) => byCode.get(c));
    return code ? byCode.get(code) : english;
  });
}

/** The fixture catalogue's names (only the languages the fixtures define; English for the rest). */
function fixtureNames(data) {
  const names = {};
  for (const [id, name] of data.CREATURES) {
    names[id] = namesFrom(data.species(name));
  }
  return { version: 1, source: 'fixtures', languages: LANGUAGES, names };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, attempts = 4) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'pokedex-species-names (github.com/YeCatherine/pokedex)' }
      });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      throw new Error(`${url}: HTTP ${res.status}`);
    } catch (error) {
      if (attempt >= attempts) throw error;
      await sleep(500 * 2 ** attempt);
    }
  }
}

async function liveNames({ base, count, concurrency = 8 }) {
  const names = {};
  let next = 1;
  let done = 0;
  const worker = async () => {
    while (next <= count) {
      const id = next;
      next += 1;
      const species = await fetchJson(`${base}pokemon-species/${id}/`);
      if (species) names[species.id] = namesFrom(species);
      done += 1;
      if (done % 100 === 0) process.stderr.write(`${done}/${count}\n`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker));
  const sorted = {};
  for (const id of Object.keys(names).sort((a, b) => Number(a) - Number(b))) sorted[id] = names[id];
  return { version: 1, source: 'pokeapi', languages: LANGUAGES, names: sorted };
}

function option(args, name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

async function main(args) {
  if (args.includes('--fixtures')) {
    const out = JSON.stringify(fixtureNames(require('../e2e/fixtures/creatures')));
    const file = option(args, '--out');
    if (file) fs.writeFileSync(file, `${out}\n`);
    else process.stdout.write(`${out}\n`);
    return;
  }
  const result = await liveNames({
    base: option(args, '--base', 'https://pokeapi.co/api/v2/'),
    count: Number(option(args, '--count', 1025))
  });
  const file = option(args, '--out', path.join(__dirname, '..', 'public', 'species-names.json'));
  fs.writeFileSync(file, `${JSON.stringify(result)}\n`);
  process.stderr.write(`${Object.keys(result.names).length} species -> ${file}\n`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { LANGUAGES, namesFrom, fixtureNames };
