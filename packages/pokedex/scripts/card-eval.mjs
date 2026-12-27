#!/usr/bin/env node
/**
 * Evaluates "Read my card" in the real app in Chromium, on the synthetic
 * cards of scripts/card-render.mjs: every card goes through the file input of
 * /camera?mode=card, and the answer is what the page shows.
 *
 *   node scripts/vision-cache.mjs && pnpm e2e:camera:build
 *   node scripts/card-eval.mjs [--set eval|tune] [--build build-e2e-camera] [--port 7252]
 *
 * --set tune prints a summary only: it is for choosing options.
 * --set eval writes services/search/evals/results/card-ocr.md as well. Do not
 * change the reader after looking at it and then report the same set again.
 */
/* global document -- used only inside callbacks that run in the browser */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { countDownloads, load, machine, serveCameraApp } from './camera-app.mjs';
import { CARD_SETS, LANGUAGES, cardSpecs, renderCards } from './card-render.mjs';
import { scoreCards } from './card-score.mjs';
import { arg, cacheDir, percentile, wilson } from './clip-common.mjs';

const SET = arg('set', 'eval');
const cache = cacheDir();
const OUT = path.resolve('../../services/search/evals/results/card-ocr.md');

const specs = cardSpecs(SET);
const files = await renderCards(specs, path.join(cache, 'cards', SET));

const app = await serveCameraApp({
  build: arg('build', 'build-e2e-camera'),
  port: Number(arg('port', '7252')),
  cache
});
const browser = await chromium.launch();
const rows = [];
const loads = [load()];
const engineMb = {};
try {
  for (const language of LANGUAGES) {
    const context = await browser.newContext();
    const downloaded = countDownloads(context);
    const page = await context.newPage();
    await page.goto(`${app.url}camera?mode=card`);
    await page.locator('.camera-select').selectOption(language);
    await page.locator('[data-reader-state] button').click();
    await page.locator('[data-reader-state="ready"]').waitFor({ timeout: 120_000 });
    engineMb[language] = downloaded(/\/(tessdata|assets\/(worker\.min|tesseract-core))/) / 1e6;
    for (const [i, spec] of specs.entries()) {
      if (spec.language !== language) continue;
      const status = page.locator('.camera-card [role="status"]');
      const before = await status.getAttribute('data-read-id');
      await page.locator('.camera-card input[type="file"]').setInputFiles(files[i]);
      await page.waitForFunction(
        (previous) => {
          const { readId, readState } = document.querySelector('.camera-card [role="status"]').dataset;
          return readId !== (previous ?? undefined) && (readState === 'done' || readState === 'failed');
        },
        before,
        { timeout: 60_000 }
      );
      const data = await status.evaluate((el) => ({ ...el.dataset }));
      if (data.readState === 'failed') throw new Error(`${spec.id}: the page could not read the image`);
      rows.push({
        ...spec,
        status: data.cardStatus,
        species: (data.cardSpecies || '').split(' ').filter(Boolean).map(Number),
        ms: Number(data.readMs)
      });
    }
    loads.push(load());
    process.stderr.write(`${language} done, load ${loads.at(-1)}\n`);
    await context.close();
  }
} finally {
  await browser.close();
  app.stop();
}

fs.mkdirSync(path.join(cache, 'results'), { recursive: true });
fs.writeFileSync(path.join(cache, 'results', `card-${SET}.json`), JSON.stringify(rows, null, 1));

const rate = (k, n) => {
  const [lo, hi] = wilson(k, n);
  return `${((100 * k) / n).toFixed(1)}% (${(100 * lo).toFixed(1)}–${(100 * hi).toFixed(1)})`;
};
const summary = (label, list) => {
  const s = scoreCards(list);
  const ms = list.map((r) => r.ms);
  return `| ${[label, s.n, rate(s.top1, s.n), rate(s.top3, s.n), rate(s.right, s.n), rate(s.notSure, s.n), rate(s.wrong, s.n), `${percentile(ms, 50)} / ${percentile(ms, 95)}`].join(' | ')} |`;
};
const table = [
  '| Card language | Cards | Top-1 | Top-3 | Named, right | Not sure | Named, wrong | ms p50 / p95 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...LANGUAGES.map((language) =>
    summary(
      language,
      rows.filter((r) => r.language === language)
    )
  ),
  summary('**all**', rows)
].join('\n');
const wrong = rows.filter((r) => r.status === 'match' && r.species[0] !== r.speciesId);
const { none } = scoreCards(rows);
const { names } = JSON.parse(fs.readFileSync('public/species-names.json', 'utf8'));
const sizes = Object.values(engineMb);

console.log(table);
for (const r of wrong) console.log(`wrong: ${r.id} shows ${r.speciesId} (${r.name}), answered ${r.species[0]}`);

if (SET === 'eval') {
  const fonts = [...new Set(rows.map((r) => r.font))].join(', ');
  fs.writeFileSync(
    OUT,
    `# "Read my card" in the browser, on synthetic cards

${new Date().toISOString().slice(0, 10)}, Chromium ${browser.version()}, headless. Machine: ${machine()}; load average ${Math.min(...loads)}–${Math.max(...loads)} during the run (other jobs were running).

${table}

Rates are of all cards, with 95% Wilson intervals.

- **Top-1 / Top-3:** the right species is first / among the up to three candidates, whatever the page says about being sure.
- **Named:** the page says "This card shows …". **Named, wrong** is the number that matters most.
- **Not sure:** the page says "Not sure" and offers candidates, or that it found no name (${none} of the ${rows.length} cards).
- **ms:** decoding the photo, text recognition (one or two looks) and matching, inside the page. Load above the number of cores inflates it.

First download: ${Math.min(...sizes).toFixed(1)}–${Math.max(...sizes).toFixed(1)} MB depending on the language (Tesseract.js 7.0.0, its WebAssembly core and one language's data).

${
  wrong.length
    ? `Wrong answers:\n\n${wrong.map((r) => `- ${r.id}: shows ${r.name} (${r.speciesId}), answered ${r.species[0]}${names[r.species[0]].includes(r.evolvesFrom) ? ', the species on its "evolves from" line' : ''}.`).join('\n')}`
    : 'No card was named wrong.'
}

## The cards

${rows.length} images, ${CARD_SETS.eval.perLanguage} per language, drawn by packages/pokedex/scripts/card-render.mjs (seed ${CARD_SETS.eval.seed}) from our own plain template: name, HP, number, invented attacks, and on about a third of them a smaller "evolves from" line with another species' name. Random font, blur, glare, tilt (perspective), turn, light and JPEG quality. No real card, scan or photo is in the set, so this measures reading under those distortions, not real cards: real layouts, foil and hands will be harder.

The language on the card is set correctly before each read, as the page asks the person to do. Fonts: ${fonts} (macOS).

Tuning: the two looks at the photo, the line-height rule and skipping "evolves from" lines were chosen on a separate set (--set tune, ${cardSpecs('tune').length} cards, seed ${CARD_SETS.tune.seed}) that shares no species with this one. Nothing was changed after this set was read.

Repeat: \`node scripts/vision-cache.mjs && pnpm e2e:camera:build && node scripts/card-eval.mjs\` in packages/pokedex.
`
  );
  console.log(`wrote ${OUT}`);
}
