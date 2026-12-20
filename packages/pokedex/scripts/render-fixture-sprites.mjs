// Renders the fixture creatures' SVG artwork (e2e/fixtures/art.js) to
// 192x192 PNGs in e2e/fixtures/sprites/, for clients that cannot draw SVG
// (React Native's Image). The fixture server serves these files.
//   node scripts/render-fixture-sprites.mjs           re-render all
//   node scripts/render-fixture-sprites.mjs --check   fail if one is missing
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, '..', 'e2e', 'fixtures');
const out = path.join(fixtures, 'sprites');
const { CREATURES, artwork } = require(path.join(fixtures, 'creatures.js'));

if (process.argv.includes('--check')) {
  const missing = CREATURES.map((c) => c[0]).filter((id) => !existsSync(path.join(out, `${id}.png`)));
  if (missing.length) {
    console.error(`missing sprite PNGs for ids ${missing.join(', ')}: run node scripts/render-fixture-sprites.mjs`);
    process.exit(1);
  }
  console.log(`fixture sprites: ${CREATURES.length} PNGs present`);
  process.exit(0);
}

const { chromium } = require('@playwright/test');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 192, height: 192 } });
for (const [id] of CREATURES) {
  const svg = artwork(id).replace('width="240" height="240"', 'width="192" height="192"');
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.locator('svg').screenshot({ path: path.join(out, `${id}.png`), omitBackground: true });
}
await browser.close();
console.log(`rendered ${CREATURES.length} sprites to ${path.relative(process.cwd(), out)}`);
