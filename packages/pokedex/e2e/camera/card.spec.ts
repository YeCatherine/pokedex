import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE, axeViolations, expect, screenshot, test } from './helpers';

test.use({ serviceWorkers: 'allow' });

interface Card {
  id: string;
  name: string;
  speciesId: number;
  file: string;
}

/** A card of the tuning set, drawn by the seeded script into the cache outside the repo. */
let card: (id: string) => Card;
test.beforeAll(() => {
  const dir = path.join(CACHE, 'cards', 'tune');
  execFileSync(process.execPath, ['scripts/card-render.mjs', '--set', 'tune', '--out', dir]);
  const cards = JSON.parse(fs.readFileSync(path.join(dir, 'cards.json'), 'utf8')) as Card[];
  card = (id) => {
    const found = cards.find((c) => c.id === id);
    if (!found) throw new Error(`no card ${id}`);
    return { ...found, file: path.join(dir, `${id}.jpg`) };
  };
});

test('"Read my card" reads a card after opt-in, in two languages, then again offline', async ({
  page,
  context,
  networkGuard
}) => {
  const english = card('tune-en-01');
  const japanese = card('tune-ja-05');
  const requested: string[] = [];
  context.on('request', (r) => requested.push(new URL(r.url()).pathname));
  const readerFiles = () => requested.filter((p) => /tessdata|tesseract|worker\.min/.test(p));

  await page.goto('camera?mode=who');
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
  await page.getByRole('tab', { name: 'Read my card' }).click();
  await expect(page).toHaveURL(/mode=card/);
  const download = page.getByRole('button', { name: 'Download text reader (7 MB)' });
  await expect(download).toBeVisible();
  expect(readerFiles(), 'nothing of the text reader before the opt-in').toEqual([]);
  expect(await axeViolations(page)).toEqual([]);

  await download.focus();
  await page.keyboard.press('Enter');
  const ready = page.locator('[data-reader-state="ready"]');
  await expect(ready).toBeVisible({ timeout: 60_000 });
  expect(readerFiles().filter((p) => p.includes('tessdata'))).toEqual(['/tessdata/eng.traineddata.gz']);

  const photo = page.getByLabel('Take or choose a photo');
  const answer = page.locator('.camera-status');
  const results = page.getByRole('list', { name: 'Creatures the card may show' });
  await photo.setInputFiles(english.file);
  await expect(answer).toHaveText(`This card shows ${english.name}.`);
  await expect(results.locator('[data-species-id]')).toHaveCount(1);
  await expect(results.locator('[data-species-id]')).toHaveAttribute('data-species-id', String(english.speciesId));
  expect(await axeViolations(page)).toEqual([]);
  await screenshot(page, 'card-result');

  // Another language is another opt-in.
  await page.getByLabel('Language on the card').selectOption('ja');
  await expect(answer).toBeEmpty();
  await page.getByRole('button', { name: /Download text reader/ }).click();
  await expect(ready).toBeVisible({ timeout: 60_000 });
  await photo.setInputFiles(japanese.file);
  await expect(answer).toHaveText(`This card shows ${japanese.name}.`);

  // Offline: the page, the reader and its language data all come from this device.
  await context.setOffline(true);
  await page.reload();
  await expect(ready).toBeVisible({ timeout: 60_000 });
  await photo.setInputFiles(english.file);
  await expect(answer).toHaveText(`This card shows ${english.name}.`);
  await context.setOffline(false);
  expect(networkGuard).toEqual([]);
});

test('a picture with no name on it gets advice, not a guess', async ({ page }) => {
  await page.goto('camera?mode=card');
  await page.getByRole('button', { name: /Download text reader/ }).click();
  await expect(page.locator('[data-reader-state="ready"]')).toBeVisible({ timeout: 60_000 });
  const blank = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 800 });
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = '#7a9';
    ctx.fillRect(0, 0, 600, 800);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page
    .getByLabel('Take or choose a photo')
    .setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: Buffer.from(blank, 'base64') });
  await expect(page.locator('.camera-status')).toContainText('No creature name found');
  await expect(page.getByRole('list', { name: 'Creatures the card may show' })).toHaveCount(0);
});

test.describe('without the service worker, so the test can break a request', () => {
  test.use({ serviceWorkers: 'block' });

  test('a language file that cannot be fetched is reported, and the next try works', async ({ page }) => {
    await page.goto('camera?mode=card');
    let broken = true;
    await page.route('**/tessdata/**', (route) => (broken ? route.fulfill({ status: 503 }) : route.continue()));
    const download = page.getByRole('button', { name: /Download text reader/ });
    await download.click();
    await expect(page.locator('.camera-card [role="alert"]')).toContainText('The text reader could not start');
    broken = false;
    await download.click();
    await expect(page.locator('[data-reader-state="ready"]')).toBeVisible({ timeout: 60_000 });
  });
});
