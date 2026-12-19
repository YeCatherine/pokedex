#!/usr/bin/env node
/**
 * Measures the Describe page's in-browser model in a real browser (P-D):
 * download + load time, on-device indexing time, query latency (submit to
 * rendered results), reload from cache, offline reload, and a small quality
 * check on the real catalogue (word match only vs. word + meaning).
 *
 *   BUILD_PATH=build-measure npx vite build
 *   node scripts/measure-browser-model.mjs [--build build-measure] [--port 5221]
 *
 * Needs network once (model download from huggingface.co). Writes
 * ../../services/search/evals/results/browser-model.{json,md}.
 */
/* global document -- used only inside page.waitForFunction / page.evaluate callbacks, which run in the browser */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const BUILD = arg('build', 'build-measure');
const PORT = Number(arg('port', '5221'));
const BASE = `http://127.0.0.1:${PORT}/pokedex/`;
const OUT = path.resolve('../../services/search/evals/results');

/** Real-catalogue questions with the species a person would accept. */
const QUALITY = [
  ['yellow mouse', ['pikachu', 'raichu', 'pichu']],
  ['tiny blue turtle', ['squirtle']],
  ['green seed creature', ['bulbasaur']],
  ['pink balloon', ['jigglypuff', 'igglybuff', 'wigglytuff']],
  ['purple ghost made of gas', ['gastly', 'haunter']],
  ['red lizard with a flame', ['charmander', 'charmeleon']],
  ['brown fox', ['vulpix', 'eevee']],
  ['big sleeping creature', ['snorlax', 'munchlax']],
  ['blue dragon serpent', ['dratini', 'dragonair']],
  ['yellow electric chick', ['pichu', 'elekid', 'electabuzz']],
  ['white seal', ['seel', 'dewgong']],
  ['psychic purple cat', ['espeon', 'mew']],
  ['gray rock snake', ['onix']],
  ['bat in a cave', ['zubat', 'golbat', 'crobat', 'noibat', 'woobat']],
  ['pink fairy', ['clefairy', 'clefable', 'cleffa']],
  ['orange dragon with wings', ['charizard', 'dragonite']],
  ['jellyfish in the sea', ['tentacool', 'tentacruel']],
  ['small green bug', ['caterpie', 'metapod']],
  ['penguin', ['piplup', 'prinplup', 'empoleon']],
  ['owl', ['hoothoot', 'noctowl', 'rowlet']]
];

const server = spawn(
  'npx',
  ['vite', 'preview', '--outDir', BUILD, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  {
    stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT) }
  }
);
const until = async (fn, ms = 30000) => {
  const end = Date.now() + ms;
  for (;;) {
    try {
      if (await fn()) return;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 250));
  }
};
await until(async () => (await fetch(BASE)).ok);

const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu'] });
const context = await browser.newContext();
const page = await context.newPage();
const results = { when: new Date().toISOString(), browser: browser.version(), runs: {} };

/** One question through the search box (no page load): submit to merged results rendered. */
const ask = async (q) => {
  const box = page.getByRole('searchbox', { name: 'What does it look like?' });
  await box.fill(q);
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page
    .locator('.ask-status')
    .filter({ hasText: `for “${q}”` })
    .waitFor({ timeout: 30000 });
  await page.locator('.describe-tier__badge').filter({ hasText: 'Meaning + word match' }).waitFor({ timeout: 30000 });
  await page.waitForFunction((question) => document.querySelector('.ask-status')?.textContent?.includes(question), q);
  const ms = Date.now() - t0;
  const names = await page.locator('.describe-result__name').allInnerTexts();
  return { ms, names: names.map((n) => n.toLowerCase()) };
};

const percentile = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

try {
  // 1. Word match only (model not installed).
  const wordOnly = {};
  for (const [q] of QUALITY) {
    await page.goto(`${BASE}describe?q=${encodeURIComponent(q)}`);
    await page
      .locator('.ask-status')
      .filter({ hasText: /match|Nothing/ })
      .waitFor();
    wordOnly[q] = (await page.locator('.describe-result__name').allInnerTexts()).map((n) => n.toLowerCase());
  }

  // 2. Install: download, load, index.
  await page.goto(`${BASE}describe`);
  await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
  const t0 = Date.now();
  await page.getByRole('button', { name: /Download model/ }).click();
  await page.getByText('The model is ready').waitFor({ timeout: 300000 });
  const installMs = Date.now() - t0;
  const readyText = await page.locator('.model-card').innerText();
  const device = /WebGPU/.test(readyText) ? 'webgpu' : 'wasm';

  // 3. Queries (warm), with the merged ranking.
  const latencies = [];
  const merged = {};
  for (const [q] of QUALITY) {
    const r = await ask(q);
    latencies.push(r.ms);
    merged[q] = r.names;
  }
  const heapMb = await page.evaluate(() => (performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null));

  // 4. Reload: model and embeddings from cache.
  let t1 = Date.now();
  await page.goto(`${BASE}describe`);
  await page.getByText('The model is ready').waitFor({ timeout: 120000 });
  const reloadMs = Date.now() - t1;

  // 5. Offline reload.
  await context.setOffline(true);
  t1 = Date.now();
  await page.goto(`${BASE}describe`);
  await page.getByText('The model is ready').waitFor({ timeout: 120000 });
  const offline = await ask('yellow mouse').then(
    (r) => ({ ok: true, ms: Date.now() - t1, top: r.names[0] }),
    (e) => ({ ok: false, error: String(e) })
  );
  await context.setOffline(false);

  const r5 = (lists) =>
    QUALITY.filter(([q, ok]) => (lists[q] || []).slice(0, 5).some((n) => ok.includes(n))).length / QUALITY.length;
  results.runs = {
    device,
    installMs,
    reloadMs,
    offline,
    queryMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95), max: Math.max(...latencies) },
    pageHeapMb: heapMb && Math.round(heapMb),
    quality: { n: QUALITY.length, wordOnlyR5: r5(wordOnly), mergedR5: r5(merged) },
    perQuery: QUALITY.map(([q, ok]) => ({
      q,
      accept: ok,
      wordTop5: (wordOnly[q] || []).slice(0, 5),
      mergedTop5: merged[q].slice(0, 5)
    }))
  };
} finally {
  await browser.close();
  server.kill();
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'browser-model.json'), JSON.stringify(results, null, 2) + '\n');
const r = results.runs;
const md = [
  '# In-browser model (Describe page), measured in a real browser',
  '',
  `${results.when.slice(0, 10)}, Chromium ${results.browser}, headless, this Mac, ${r.device === 'webgpu' ? 'WebGPU' : 'WebAssembly'} backend. Model all-MiniLM-L6-v2 (q8). Fusion weight of meaning: 0.5.`,
  '',
  '| Measure | Value |',
  '| --- | --- |',
  `| First install: download + load + embed 1025 descriptions | ${(r.installMs / 1000).toFixed(1)} s |`,
  `| Reload (model + embeddings from cache) | ${(r.reloadMs / 1000).toFixed(1)} s |`,
  `| Offline reload, then a query | ${r.offline.ok ? (r.offline.ms / 1000).toFixed(1) + ' s, top hit ' + r.offline.top : 'failed: ' + r.offline.error} |`,
  `| Query, submit to merged results rendered (p50 / p95 / max, n=${r.quality.n}) | ${r.queryMs.p50} / ${r.queryMs.p95} / ${r.queryMs.max} ms |`,
  `| Page JS heap after queries (worker not included) | ${r.pageHeapMb ?? 'n/a'} MB |`,
  `| Real-catalogue recall@5, word match only | ${(r.quality.wordOnlyR5 * 100).toFixed(0)}% |`,
  `| Real-catalogue recall@5, word + meaning | ${(r.quality.mergedR5 * 100).toFixed(0)}% |`,
  '',
  'The real index holds structured fields only (colour, shape, habitat, genus, size; no flavour text).',
  'Quality set: 20 questions with the species a person would accept (see scripts/measure-browser-model.mjs). Small set, one run.',
  ''
].join('\n');
fs.writeFileSync(path.join(OUT, 'browser-model.md'), md);
console.log(md);
