#!/usr/bin/env node
/**
 * Evaluates "Who is this?" photo search without train/test overlap: the
 * index holds the official artwork, the queries are other pictures of the
 * same species from PokeAPI's public sprite set (the small game sprites and
 * the HOME renders).
 *
 *   node scripts/clip-eval.mjs node [--count 1025]
 *       accuracy of every query on ONNX Runtime for Node (same model and weights)
 *   node scripts/clip-eval.mjs browser [--build build-e2e-camera] [--port 7251] [--per-set 100]
 *       the real app in Chromium, on WebGPU and on WebAssembly: install the model on /camera,
 *       feed queries through the file input, read the ranked cards; accuracy, latency,
 *       download size, memory
 *   node scripts/clip-eval.mjs report
 *       writes services/search/evals/results/clip.md from the two runs
 *
 * All take --cache <dir>. Raw results stay in <cache>/results, outside the repo.
 */
/* global document -- used only inside callbacks that run in the browser */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { countDownloads, load, machine, serveCameraApp } from './camera-app.mjs';
import { CLIP_DTYPE, CLIP_MODEL, SETS, arg, cacheDir, cached, percentile, pool, wilson } from './clip-common.mjs';

const MODE = process.argv[2];
const COUNT = Number(arg('count', '1025'));
const cache = cacheDir();
const RAW = path.join(cache, 'results');
const QUERY_SETS = ['sprite', 'home'];

const save = (name, result) => {
  fs.mkdirSync(RAW, { recursive: true });
  const file = path.join(RAW, name);
  fs.writeFileSync(file, JSON.stringify(result));
  console.log(`wrote ${file}`);
};

/** Query files per set; species PokeAPI has no picture for are left out (and counted). */
async function queries() {
  const ids = Array.from({ length: COUNT }, (_, i) => i + 1);
  const out = {};
  for (const set of QUERY_SETS) {
    const files = await pool(ids, 4, (id) => cached(SETS[set](id), path.join(cache, 'sprites')));
    out[set] = ids.map((id, i) => ({ id, file: files[i] })).filter((q) => q.file);
  }
  return out;
}

async function runNode() {
  const { loadVision } = await import('./clip-index.mjs');
  const meta = JSON.parse(fs.readFileSync('public/clip-index.json', 'utf8'));
  const bin = fs.readFileSync('public/clip-index.bin');
  const index = new Float16Array(new Uint8Array(bin).buffer);
  const embed = await loadVision();
  const sets = await queries();
  const result = { sets: {} };
  for (const set of QUERY_SETS) {
    const rows = [];
    for (const q of sets[set]) {
      const v = await embed(q.file);
      const scores = meta.ids.map((sid, r) => {
        let dot = 0;
        for (let j = 0; j < meta.dim; j++) dot += index[r * meta.dim + j] * v[j];
        return [sid, dot];
      });
      scores.sort((a, b) => b[1] - a[1]);
      rows.push({ id: q.id, top: scores.slice(0, 5).map(([sid]) => sid) });
      if (rows.length % 200 === 0) process.stderr.write(`${set} ${rows.length}/${sets[set].length}\n`);
    }
    result.sets[set] = { missing: COUNT - sets[set].length, rows };
  }
  save('clip-eval-node.json', result);
}

/** Resident memory of the browser's page and GPU processes in MB (macOS and Linux `ps`). */
const processMemory = (root) => {
  const table = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .map((l) => l.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, rss, command]) => ({ pid: Number(pid), ppid: Number(ppid), mb: Number(rss) / 1024, command }));
  const family = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of table) {
      if (family.has(p.ppid) && !family.has(p.pid)) {
        family.add(p.pid);
        grew = true;
      }
    }
  }
  const sum = (type) =>
    Math.round(
      table.filter((p) => family.has(p.pid) && p.command.includes(`--type=${type}`)).reduce((s, p) => s + p.mb, 0)
    );
  return { page: sum('renderer'), gpu: sum('gpu-process') };
};

async function runBrowser() {
  const { chromium } = await import('@playwright/test');
  const PER_SET = Number(arg('per-set', '100'));
  const sets = await queries();
  // An even spread over the national dex, the same species for both backends.
  const pick = (list) => Array.from({ length: PER_SET }, (_, i) => list[Math.floor((i * list.length) / PER_SET)]);
  const app = await serveCameraApp({
    build: arg('build', 'build-e2e-camera'),
    port: Number(arg('port', '7251')),
    cache
  });
  const result = { when: new Date().toISOString().slice(0, 10), machine: machine(), devices: {} };
  try {
    for (const device of ['webgpu', 'wasm']) {
      // The full Chromium in its headless mode: the smaller headless shell has no GPU.
      const server = await chromium.launchServer({
        channel: 'chromium',
        args: device === 'webgpu' ? ['--enable-unsafe-webgpu', '--use-angle=metal'] : []
      });
      const browser = await chromium.connect(server.wsEndpoint());
      const pid = server.process().pid;
      result.browser = browser.version();
      const context = await browser.newContext();
      const downloaded = countDownloads(context);
      const page = await context.newPage();
      if (device === 'wasm') {
        // No WebGPU in the worker either: the app must take its WebAssembly path by itself.
        await context.route(/clip\.worker-.*\.js$/, async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            body: `Object.defineProperty(Object.getPrototypeOf(navigator), 'gpu', { get: () => undefined });\n${await response.text()}`
          });
        });
      }
      await page.goto(`${app.url}camera?mode=who`);
      if (device === 'webgpu') {
        // A software adapter would make the numbers meaningless.
        result.gpu = await page.evaluate(async () => {
          const adapter = await navigator.gpu.requestAdapter();
          const { vendor, architecture, isFallbackAdapter } = adapter.info;
          return `${vendor} ${architecture}${isFallbackAdapter ? ' (software)' : ''}`;
        });
      }
      const idle = processMemory(pid);
      const loads = [load()];
      const started = Date.now();
      await page.locator('[data-model-state] button').click();
      const ready = page.locator('[data-model-state="ready"]');
      await ready.waitFor({ timeout: 900_000 });
      const installMs = Date.now() - started;
      const used = await ready.getAttribute('data-device');
      if (used !== device) throw new Error(`wanted ${device}, the app used ${used}`);
      const out = { installMs, sets: {} };
      for (const set of QUERY_SETS) {
        const rows = [];
        for (const q of pick(sets[set])) {
          const status = page.locator('.camera-who [role="status"]');
          const before = await status.getAttribute('data-search-id');
          await page.locator('.camera-who input[type="file"]').setInputFiles(q.file);
          await page.waitForFunction(
            (previous) => {
              const { searchId, searchState } = document.querySelector('.camera-who [role="status"]').dataset;
              return searchId !== (previous ?? undefined) && searchState === 'done';
            },
            before,
            { timeout: 120_000 }
          );
          const ms = Number(await status.getAttribute('data-search-ms'));
          const top = await page
            .locator('.camera-who [data-species-id]')
            .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-species-id'))));
          rows.push({ id: q.id, top, ms });
        }
        out.sets[set] = { rows };
        loads.push(load());
        process.stderr.write(`${device} ${set}: ${rows.length} queries, load ${loads.at(-1)}\n`);
      }
      out.firstMs = out.sets[QUERY_SETS[0]].rows[0].ms;
      out.load = [Math.min(...loads), Math.max(...loads)];
      out.memory = { idle, after: processMemory(pid) };
      out.downloadedMb = {
        model: downloaded(/\/models\//) / 1e6,
        runtime: downloaded(/\/assets\/(ort-|clip\.worker)/) / 1e6,
        index: downloaded(/\/clip-index\./) / 1e6
      };
      result.devices[device] = out;
      await browser.close();
      await server.close();
    }
  } finally {
    app.stop();
  }
  save('clip-eval-browser.json', result);
}

function report() {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(RAW, name), 'utf8'));
  const node = read('clip-eval-node.json');
  const browser = read('clip-eval-browser.json');
  const label = { sprite: 'Game sprites', home: 'HOME renders' };
  const device = { webgpu: 'WebGPU', wasm: 'WebAssembly' };
  const rate = (k, n) => {
    const [lo, hi] = wilson(k, n);
    return `${((100 * k) / n).toFixed(1)}% (${(100 * lo).toFixed(1)}–${(100 * hi).toFixed(1)})`;
  };
  const accuracy = (name, set, rows) => {
    const top = (k) => rows.filter((r) => r.top.slice(0, k).includes(r.id)).length;
    return `| ${name} | ${label[set]} | ${rows.length} | ${rate(top(1), rows.length)} | ${rate(top(5), rows.length)} |`;
  };
  const runs = Object.entries(browser.devices);
  // The same queries, answered by the browser and by Node: how often is the first answer the same?
  const agreement = runs.map(([name, d]) => {
    const pairs = QUERY_SETS.flatMap((set) =>
      d.sets[set].rows.map((r) => [r, node.sets[set].rows.find((n) => n.id === r.id)])
    );
    return `${device[name]} ${pairs.filter(([a, b]) => a.top[0] === b.top[0]).length} of ${pairs.length}`;
  });
  const p50 = (name) =>
    percentile(
      QUERY_SETS.flatMap((set) => browser.devices[name].sets[set].rows.map((r) => r.ms)),
      50
    );
  const latency = runs.map(([name, d]) => {
    const ms = QUERY_SETS.flatMap((set) => d.sets[set].rows.map((r) => r.ms));
    const { idle, after } = d.memory;
    return `| ${device[name]} | ${ms.length} | ${percentile(ms, 50)} | ${percentile(ms, 95)} | ${d.firstMs} | ${(d.installMs / 1000).toFixed(1)} s | ${idle.page} → ${after.page} MB | ${idle.gpu} → ${after.gpu} MB | ${d.load[0]}–${d.load[1]} |`;
  });
  const size = browser.devices.wasm.downloadedMb;
  const answers = (name) => QUERY_SETS.flatMap((set) => browser.devices[name].sets[set].rows.map((r) => r.top[0]));
  const [gpu, cpu] = [answers('webgpu'), answers('wasm')];
  const same = gpu.filter((id, i) => id === cpu[i]).length;
  const missing = QUERY_SETS.map((set) => node.sets[set].missing);
  const file = path.resolve('../../services/search/evals/results/clip.md');
  fs.writeFileSync(
    file,
    `# "Who is this?" photo search: CLIP in the browser

${browser.when}, Chromium ${browser.browser}, headless. Machine: ${browser.machine}. Other jobs were running; the load average is beside each latency.

Model: ${CLIP_MODEL}, image tower, ${CLIP_DTYPE} weights on both backends. Index: one embedding of the official artwork for each of the 1,025 species.

## Accuracy

| Runtime | Queries | n | Top-1 | Top-5 |
| --- | --- | --- | --- | --- |
${QUERY_SETS.map((set) => accuracy('ONNX Runtime, Node', set, node.sets[set].rows)).join('\n')}
${runs.flatMap(([name, d]) => QUERY_SETS.map((set) => accuracy(`Chromium, ${device[name]}`, set, d.sets[set].rows))).join('\n')}

95% Wilson intervals. The queries are different pictures from the ones in the index: the default game sprite (96 px, transparent) and the HOME render of each species, from the same public PokeAPI sprite set. ${missing.every((m) => m === 0) ? 'No species was left out.' : `Species without a picture, left out: ${missing.join(' and ')}.`} The Node run asks for every species; the browser runs ask for an even spread over the national dex, through the app's own file input. Same first answer as Node on the same queries: ${agreement.join(', ')}. The two browser backends agree with each other on ${same} of ${gpu.length}.

These are clean pictures of the creature alone on white. Photos of toys, drawings or screens were not measured and should do worse. No setting was tuned, on these pictures or others.

## Speed, memory, download

| Backend | Queries | ms p50 | ms p95 | First query, ms | Download, start and load | Page process | GPU process | Load average |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${latency.join('\n')}

- **WebGPU** ran on a real GPU adapter (${browser.gpu}). With these q8 weights it was ${p50('webgpu') < p50('wasm') ? 'faster' : 'slower'} than WebAssembly (p50 ${p50('webgpu')} against ${p50('wasm')} ms); other weights (fp16, twice the download) were not measured.
- **ms:** inside the worker, from pixels to the ranked list (preprocessing, model, comparison with 1,025 rows).
- **Download, start and load:** from a local server, so the network costs nothing here.
- **Memory:** resident size of Chromium's processes before the opt-in and after the last query.
- **WebAssembly** runs on one thread: GitHub Pages does not send the headers that threads need.
- **First download:** ${(size.model + size.runtime + size.index).toFixed(0)} MB uncompressed: model ${size.model.toFixed(1)}, ONNX Runtime and the worker ${size.runtime.toFixed(1)}, index ${size.index.toFixed(1)}. Later visits load from the browser's caches, offline too.

Repeat, in packages/pokedex: \`node scripts/vision-cache.mjs && node scripts/clip-index.mjs && pnpm e2e:camera:build\`, then \`node scripts/clip-eval.mjs\` with \`node\`, \`browser\` and \`report\`.
`
  );
  console.log(`wrote ${file}`);
}

const run = { node: runNode, browser: runBrowser, report }[MODE];
if (!run) {
  console.error('usage: node scripts/clip-eval.mjs node|browser|report [options]');
  process.exit(2);
}
await run();
