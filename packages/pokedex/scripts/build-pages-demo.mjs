#!/usr/bin/env node
/**
 * Builds the static live demo for GitHub Pages
 * (https://yecatherine.github.io/pokedex-monorepo/) into build-pages/: the app
 * on the 30 original creatures of the offline fixtures, with the guided tour,
 * and every REST answer, sprite and data file it can ask for inside the build.
 * The folder works from any static host at /pokedex-monorepo/ and makes no
 * request to any other host.
 *
 *   pnpm build:pages-demo            (from packages/pokedex)
 *
 * 1. vite build with VITE_STATIC_API=1 (REST answers read from JSON files, see
 *    src/shared/data/staticApi.ts), VITE_DEMO_TOUR=1 and the fixture settings,
 *    every URL pointing into <base>demo-data/.
 * 2. Starts the fixture server (e2e/fixtures/server.js) and snapshots every
 *    REST resource the app reads: each creature's pokemon and pokemon-species
 *    record by name and by id, the catalogue list, the language list, then
 *    every move and evolution chain those records link to, until nothing new
 *    turns up. Files are named by staticApiFile(), the same function the app
 *    maps its requests with.
 * 3. Copies both sprite paths (<id>.png, other/official-artwork/<id>.png) as
 *    real PNGs, the logo, the visual index and the species names.
 * 4. Serves build-pages like GitHub Pages (STATIC_ONLY=1, STATIC_HOST=gh-pages)
 *    and walks every route in Chromium: every detail and move page, the list
 *    with search, sort and filters, Compare, Describe, Collection, all eight
 *    languages. Any failed request, any request to another host, or any page
 *    that does not render fails the build.
 *
 * --walk-only skips steps 1-3 and walks the build-pages/ already there.
 *
 * --live (build:pages-demo:live) builds the demo on real Pokémon instead: the
 * visitor's browser reads PokéAPI and its sprites directly, so nothing of
 * theirs is copied into the build. Steps 2-3 are skipped and the walk allows
 * pokeapi.co and raw.githubusercontent.com (it needs the network).
 *
 * PUBLIC_BASE (default /pokedex-monorepo/) is the path the site is served at.
 *
 * Ports: PAGES_DEMO_API_PORT (default 7741) and PAGES_DEMO_PORT (default 7742).
 * Never contacts the network.
 */
/* global window, document, localStorage -- used inside callbacks that run in the page */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticApiFile } from '../src/shared/data/staticApi.ts';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Where the site is served: the repository's GitHub Pages path unless PUBLIC_BASE says otherwise. */
const BASE = (process.env.PUBLIC_BASE || '/pokedex-monorepo/').replace(/\/?$/, '/');
const OUT_NAME = 'build-pages';
const OUT = path.join(ROOT, OUT_NAME);
const DATA = 'demo-data';
const API_PORT = Number(process.env.PAGES_DEMO_API_PORT || 7741);
const PAGES_PORT = Number(process.env.PAGES_DEMO_PORT || 7742);
/** REST resources the app reads (shared/data/PokemonListService.ts); links to others are not followed. */
const RESOURCES = new Set(['pokemon', 'pokemon-species', 'move', 'evolution-chain']);
const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans'];

const data = require('../e2e/fixtures/creatures.js');
const WALK_ONLY = process.argv.includes('--walk-only');
/** Real Pokémon read from PokéAPI by the browser, instead of the fixture snapshot. */
const LIVE = process.argv.includes('--live') || process.env.PAGES_DEMO_DATA === 'live';
/** The only other hosts the live demo may call. */
const LIVE_HOSTS = ['https://pokeapi.co', 'https://raw.githubusercontent.com'];

const step = (message) => console.log(`\n▸ ${message}`);
const fail = (message) => {
  console.error(`\n✖ build:pages-demo: ${message}`);
  process.exit(1);
};

// 1. Build ----------------------------------------------------------------

/** The demo's build settings: fixture flags, every URL inside the build, no server features. */
const buildEnv = () => {
  const env = { ...process.env };
  // Anything that would build a server feature in, or point outside the build, stays out.
  for (const name of Object.keys(env)) if (/^(VITE|REACT_APP)_/.test(name)) delete env[name];
  const buildId = process.env.VITE_BUILD_ID ? { VITE_BUILD_ID: process.env.VITE_BUILD_ID } : {};
  if (LIVE)
    return {
      ...env,
      PUBLIC_BASE: BASE,
      BUILD_PATH: OUT_NAME,
      GENERATE_SOURCEMAP: 'false',
      VITE_DEMO_TOUR: '1',
      VITE_DEMO_DATA: 'live',
      ...buildId
    };
  return {
    ...env,
    PUBLIC_BASE: BASE,
    BUILD_PATH: OUT_NAME,
    GENERATE_SOURCEMAP: 'false',
    VITE_STATIC_API: '1',
    VITE_DEMO_TOUR: '1',
    VITE_POKEAPI_BASE_URL: `${BASE}${DATA}/api/v2/`,
    VITE_SPRITE_BASE_URL: `${BASE}${DATA}/sprites/pokemon`,
    VITE_LOGO_URL: `${BASE}${DATA}/logo.svg`,
    VITE_VISUAL_INDEX_URL: `${BASE}${DATA}/visual-index.json`,
    VITE_SPECIES_NAMES_URL: `${BASE}${DATA}/species-names.json`,
    VITE_RANDOM_SEED: '7',
    ...(process.env.VITE_BUILD_ID ? { VITE_BUILD_ID: process.env.VITE_BUILD_ID } : {})
  };
};

if (!WALK_ONLY) {
  step(`vite build -> ${OUT_NAME}/ (base ${BASE})`);
  const built = spawnSync('pnpm', ['exec', 'vite', 'build'], { cwd: ROOT, env: buildEnv(), stdio: 'inherit' });
  if (built.status !== 0) fail('vite build failed');
}

// 2. Snapshot the REST answers -------------------------------------------

const startServer = (port, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['e2e/fixtures/server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port), ...env },
      stdio: ['ignore', 'pipe', 'inherit']
    });
    child.on('exit', (code, signal) => {
      if (process.env.PAGES_DEMO_VERBOSE) console.log(`  fixture server on ${port} exited (${code ?? signal})`);
      reject(new Error(`fixture server on ${port} exited (${code ?? signal})`));
    });
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('fixture server on')) resolve(child);
    });
  });

const write = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};

/** The path of a REST resource ("pokemon/7"), from a link in an answer, or null if the app never reads it. */
const resourceOf = (url) => {
  const match = /\/api\/v2\/([^?#]+?)\/?$/.exec(url);
  if (!match) return null;
  return RESOURCES.has(match[1].split('/')[0]) && match[1].split('/').length === 2 ? match[1] : null;
};

const linksIn = (value, found = []) => {
  if (Array.isArray(value)) value.forEach((item) => linksIn(item, found));
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) {
      if (key === 'url' && typeof item === 'string') found.push(item);
      else linksIn(item, found);
    }
  return found;
};

const snapshotApi = async (origin) => {
  const seeds = ['pokemon-species?limit=1200', 'language'];
  for (const [id, name] of data.CREATURES) {
    seeds.push(`pokemon/${name}`, `pokemon/${id}`, `pokemon-species/${name}`, `pokemon-species/${id}`);
  }
  const queue = [...seeds];
  const seen = new Set();
  const files = new Map();
  while (queue.length) {
    const request = queue.shift();
    const file = staticApiFile(request);
    if (seen.has(file)) continue;
    seen.add(file);
    const res = await fetch(`${origin}/api/v2/${request}`);
    if (res.status !== 200) fail(`GET /api/v2/${request} answered ${res.status}`);
    const body = await res.text();
    const json = JSON.parse(body);
    // The host decodes the URL path, so the file is stored under the decoded name.
    write(path.join(OUT, DATA, 'api/v2', decodeURIComponent(file)), body);
    files.set(file, body.length);
    for (const link of linksIn(json)) {
      const resource = resourceOf(link);
      if (resource) queue.push(resource);
    }
  }
  return files;
};

const isPng = (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

const copySprites = async (origin) => {
  let count = 0;
  for (const [id] of data.CREATURES) {
    for (const sprite of [`${id}.png`, `other/official-artwork/${id}.png`]) {
      // No image/svg+xml in Accept: the fixture server answers with a real PNG.
      const res = await fetch(`${origin}/sprites/pokemon/${sprite}`, { headers: { accept: 'image/png' } });
      const body = Buffer.from(await res.arrayBuffer());
      if (res.status !== 200 || !isPng(body)) fail(`sprite ${sprite} is not a PNG (${res.status})`);
      write(path.join(OUT, DATA, 'sprites/pokemon', sprite), body);
      count += 1;
    }
  }
  return count;
};

const copyFixtures = async (origin) => {
  for (const [from, to] of [
    ['/fixtures/logo.svg', 'logo.svg'],
    ['/fixtures/visual-index.json', 'visual-index.json'],
    ['/fixtures/species-names.json', 'species-names.json']
  ]) {
    const res = await fetch(`${origin}${from}`);
    if (res.status !== 200) fail(`${from} answered ${res.status}`);
    write(path.join(OUT, DATA, to), Buffer.from(await res.arrayBuffer()));
  }
};

if (!WALK_ONLY && !LIVE) {
  step(`snapshot the fixture data into ${OUT_NAME}/${DATA}/`);
  const apiServer = await startServer(API_PORT, { BUILD_DIR: OUT_NAME });
  try {
    const origin = `http://127.0.0.1:${API_PORT}`;
    const answers = await snapshotApi(origin);
    const sprites = await copySprites(origin);
    await copyFixtures(origin);
    console.log(`  ${answers.size} REST answers, ${sprites} sprites, logo, visual index, species names`);
  } finally {
    apiServer.kill('SIGTERM');
  }
}
if (!LIVE && !fs.existsSync(path.join(OUT, DATA, 'api/v2/language.json')))
  fail(`no demo data in ${OUT_NAME}/; run without --walk-only`);

// 3. Walk the built demo like a visitor on GitHub Pages ------------------

const walk = async () => {
  const { chromium } = await import('@playwright/test');
  const pagesServer = await startServer(PAGES_PORT, {
    BUILD_DIR: OUT_NAME,
    BASE_PATH: BASE,
    STATIC_ONLY: '1',
    STATIC_HOST: 'gh-pages'
  });
  const origin = `http://127.0.0.1:${PAGES_PORT}`;
  const allowed = new Set([origin, ...(LIVE ? LIVE_HOSTS : [])]);
  const problems = [];
  let browser = await chromium.launch();
  try {
    /** A fresh context; relaunches the browser if it went away (a crashed headless shell is not the demo's fault). */
    const newContext = async () => {
      if (!browser.isConnected()) browser = await chromium.launch();
      return browser.newContext({ serviceWorkers: 'block' });
    };
    const visit = async (route, options = {}, attempt = 1) => {
      const { ready, language = 'en', collection } = options;
      const found = [];
      let context;
      try {
        context = await newContext();
        await context.addInitScript(
          ([lang, saved]) => {
            localStorage.setItem('pokedex.language', lang);
            // The tour stays closed while walking; the e2e spec covers it.
            localStorage.setItem('pokedex.demoTour', 'done');
            // The previous version's format, which the app moves over on first read.
            if (saved) localStorage.setItem('capturedPokemonList', JSON.stringify(saved));
          },
          [language, collection]
        );
        await context.route('**/*', (r) => {
          const url = r.request().url();
          if (url.startsWith('data:') || allowed.has(new URL(url).origin)) return r.continue();
          found.push(`${route}: request to another host ${url}`);
          return r.abort('blockedbyclient');
        });
        const page = await context.newPage();
        // In flight, except the service worker check, which never finishes while workers are blocked.
        const inFlight = new Set();
        page.on('request', (req) => !req.url().endsWith('/service-worker.js') && inFlight.add(req));
        page.on('requestfinished', (req) => inFlight.delete(req));
        page.on('response', (res) => {
          // Deep links are a 404 document on Pages (the app boots from 404.html); every other answer must exist.
          if (res.status() >= 400 && res.request().resourceType() !== 'document')
            found.push(`${route}: ${res.status()} ${res.url()}`);
        });
        page.on('requestfailed', (req) => {
          inFlight.delete(req);
          const reason = req.failure()?.errorText ?? '';
          if (!reason.includes('ERR_ABORTED') && !reason.includes('blockedbyclient'))
            found.push(`${route}: failed ${req.url()} (${reason})`);
        });
        await page.goto(`${origin}${BASE}${route}`);
        if (ready) await ready(page);
        // Scroll to the end so lazy images (every card's artwork) are requested too.
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        // Settled: no request in flight for half a second (at most 10 s).
        let quiet = 0;
        for (let waited = 0; waited < 10000 && quiet < 500; waited += 100) {
          await page.waitForTimeout(100);
          quiet = inFlight.size > 0 ? 0 : quiet + 100;
        }
      } catch (error) {
        if (!browser.isConnected() && attempt === 1) {
          console.log(`  the browser went away on /${route}; walking it again`);
          return visit(route, options, 2);
        }
        found.push(`${route}: ${error.message.split('\n')[0]}`);
      } finally {
        await context?.close().catch(() => undefined);
      }
      problems.push(...found);
      if (process.env.PAGES_DEMO_VERBOSE) console.log(`  walked /${route} (${language})`);
    };
    const cards = (count) => async (page) => {
      await page
        .locator('main .pokemon-card')
        .nth(count - 1)
        .waitFor({ timeout: 10000 });
    };
    if (LIVE) {
      const heading = (page) => page.getByRole('heading', { level: 1 }).waitFor({ timeout: 20000 });
      await visit('', { ready: cards(12) });
      await visit('pokemon/pikachu', { ready: heading });
      await visit('compare?names=bulbasaur,charmander,squirtle', {
        ready: (page) => page.locator('main tfoot td').nth(2).waitFor({ timeout: 20000 })
      });
      await visit('describe?q=yellow%20mouse', {
        ready: (page) => page.getByRole('list', { name: 'Matches' }).waitFor({ timeout: 20000 })
      });
      await visit('no/such/page');
      return { problems, pages: 5 };
    }
    const names = data.CREATURES.map(([, name]) => name);

    await visit('', { ready: cards(30) });
    for (const language of LANGUAGES.slice(1)) await visit('', { ready: cards(30), language });
    await visit('?q=lynx&sort=name-desc', { ready: cards(3) });
    await visit('?type=water&sort=number-desc', { ready: cards(1) });
    for (const name of names) {
      await visit(`pokemon/${name}`, {
        ready: (page) => page.getByRole('heading', { level: 1 }).waitFor({ timeout: 10000 })
      });
    }
    const moves = fs.readdirSync(path.join(OUT, DATA, 'api/v2/move')).map((file) => file.replace(/\.json$/, ''));
    for (const move of moves) await visit(`move/${move}`, { ready: cards(1) });
    await visit(`compare?names=${names.slice(0, 3).join(',')}`, {
      ready: (page) => page.locator('main tfoot td').nth(2).waitFor({ timeout: 10000 })
    });
    await visit('describe?q=golden%20fox', {
      ready: (page) => page.getByRole('list', { name: 'Matches' }).waitFor({ timeout: 10000 })
    });
    await visit('collection', {
      collection: names.slice(0, 5).map((name) => ({ id: data.CREATURES.find((c) => c[1] === name)[0], name })),
      ready: cards(5)
    });
    await visit('no/such/page');
    return { problems, pages: 1 + (LANGUAGES.length - 1) + 2 + names.length + moves.length + 4 };
  } finally {
    await browser.close();
    pagesServer.kill('SIGTERM');
  }
};

const started = Date.now();
step(`walk every route at http://127.0.0.1:${PAGES_PORT}${BASE} like GitHub Pages`);
const { problems, pages } = await walk();
if (problems.length) fail(`the static demo is incomplete:\n  ${[...new Set(problems)].join('\n  ')}`);
console.log(
  `  ${pages} pages in ${Math.round((Date.now() - started) / 1000)} s, no failed request, ${LIVE ? 'no host but PokéAPI' : 'no other host'}`
);

const sizeOf = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .reduce(
      (sum, entry) =>
        sum + (entry.isDirectory() ? sizeOf(path.join(dir, entry.name)) : fs.statSync(path.join(dir, entry.name)).size),
      0
    );
console.log(`\n✔ ${OUT_NAME}/ is ready for ${BASE} (${(sizeOf(OUT) / 1024 / 1024).toFixed(1)} MB)`);
