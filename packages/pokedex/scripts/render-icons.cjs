/**
 * Renders the app icons in public/icons from their SVG sources, at the exact
 * pixel sizes the manifest and index.html declare. Run after changing an SVG:
 *
 *   node scripts/render-icons.cjs
 *
 * Uses the Chromium that Playwright installs; no network.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');

const DIR = path.join(__dirname, '..', 'public', 'icons');
const OUTPUTS = [
  { source: 'icon.svg', file: 'icon-192.png', size: 192, transparent: true },
  { source: 'icon.svg', file: 'icon-512.png', size: 512, transparent: true },
  { source: 'icon-maskable.svg', file: 'icon-maskable-512.png', size: 512, transparent: false },
  { source: 'icon-maskable.svg', file: 'apple-touch-icon-180.png', size: 180, transparent: false }
];

(async () => {
  const browser = await chromium.launch();
  for (const { source, file, size, transparent } of OUTPUTS) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const svg = fs.readFileSync(path.join(DIR, source), 'utf8');
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`
    );
    await page.screenshot({ path: path.join(DIR, file), omitBackground: transparent });
    await page.close();
    console.log(`${file} ${size}x${size}`);
  }
  await browser.close();
})();
