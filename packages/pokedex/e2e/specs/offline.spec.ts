import { chromium } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { goOffline, goOnline } from '../fixtures/offline';

/**
 * The saved collection works offline (P15b), with the real service worker:
 * species captured from their cards, without ever opening them, can be
 * browsed after the connection drops, after a reload, in a new page and
 * after the browser restarts. Pages that were never saved say they need a
 * connection, and recover when it returns.
 */
test.use({ serviceWorkers: 'allow' });

const SAVED = ['fernlynx', 'cloudseal'];

const controlled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15000 });

/** Explore, wait for the service worker, capture SAVED from their cards. */
const captureFromCards = async (page: Page) => {
  await page.goto('');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await controlled(page);
  for (const name of SAVED) {
    const button = page.getByRole('button', { name: `Capture ${name}` }).first();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
};

/** Everything a saved species' card and detail page need is in Cache Storage. */
const savedForOffline = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(async (names) => {
          const missing: string[] = [];
          for (const name of names) {
            for (const path of [`api/v2/pokemon/${name}`, `api/v2/pokemon-species/${name}`]) {
              if (!(await caches.match(`${location.origin}/${path}`))) missing.push(path);
            }
          }
          return missing;
        }, SAVED),
      { timeout: 15000 }
    )
    .toEqual([]);

const expectSavedCollection = async (page: Page) => {
  const cards = page.locator('main .pokemon-card');
  await expect(cards).toHaveCount(SAVED.length);
  for (const name of SAVED) {
    const card = cards.filter({ hasText: name });
    await expect(card.locator('.pokemon-card__types .forma-chip').first()).toBeVisible();
    const art = card.locator('img').first();
    await expect(art).toHaveAttribute('src', /\.png$/);
    await expect.poll(() => art.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
};

/** A saved species' detail page; fernlynx has an evolution chain, cloudseal is a single stage. */
const expectSavedDetail = async (page: Page, name: string) => {
  await page.locator('main .pokemon-card').filter({ hasText: name }).first().getByRole('link').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name[0].toUpperCase() + name.slice(1));
  await expect(page.getByRole('table', { name: /stats/i })).toBeVisible();
  if (name === 'fernlynx') {
    await expect(page.getByRole('heading', { name: 'Evolution' })).toBeVisible();
    await expect(page.getByLabel('Evolution').getByRole('link', { name: 'thornlynx' })).toBeVisible();
  }
  await expect(page.locator('.load-error')).toHaveCount(0);
  await expect(page.locator('.notice')).toHaveCount(0);
};

const originOf = (baseURL: string | undefined) => new URL(baseURL as string).origin;

test('captured species stay browsable offline: collection, reload, details, new page', async ({
  page,
  context,
  baseURL
}) => {
  await captureFromCards(page);
  await savedForOffline(page);

  await goOffline(context, originOf(baseURL));
  await page.goto('collection');
  await expect(page.getByRole('status').filter({ hasText: /offline/i })).toBeVisible();
  await expectSavedCollection(page);
  const logo = page.locator('header img').first();
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.reload();
  await expectSavedCollection(page);
  await expectSavedDetail(page, 'cloudseal');

  const second = await context.newPage();
  await second.goto('collection');
  await expectSavedCollection(second);
  await expectSavedDetail(second, 'fernlynx');
  await goOnline(context);
});

test('browsing can never evict saved species: they survive the browsing caches being emptied', async ({
  page,
  context,
  baseURL
}) => {
  await captureFromCards(page);
  await savedForOffline(page);
  // What heavy browsing or a quota purge does to the size-limited caches.
  const emptied = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((n) => /^pokedex-(api|sprites)-/.test(n));
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) await cache.delete(request);
    }
    return names;
  });
  expect(emptied.length).toBeGreaterThan(0);

  await goOffline(context, originOf(baseURL));
  await page.goto('collection');
  await expectSavedCollection(page);
  await expectSavedDetail(page, 'fernlynx');
  await goOnline(context);
});

test('an unsaved page offline says it needs a connection, and recovers when it returns', async ({
  page,
  context,
  baseURL
}) => {
  // Start where no creature data is read, so nothing about owlumen is cached.
  await page.goto('collection');
  await expect(page.getByRole('heading', { name: 'Nothing captured yet' })).toBeVisible();
  await controlled(page);
  await goOffline(context, originOf(baseURL));
  // Really offline: the service worker cannot reach the network either.
  expect(
    await page.evaluate(() =>
      fetch('/api/v2/pokemon/owlumen').then(
        () => 'answered',
        () => 'failed'
      )
    )
  ).toBe('failed');
  await page.goto('pokemon/owlumen');
  const failure = page.locator('.load-error');
  await expect(failure).toHaveAttribute('data-error-kind', 'offline');
  await expect(failure).toContainText(/offline/i);

  await goOnline(context);
  await expect(page.getByRole('status').filter({ hasText: /offline/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Owlumen');
});

test('the saved collection is still there offline after the browser restarts', async ({ baseURL }, testInfo) => {
  const profile = testInfo.outputPath('profile');
  const launch = () =>
    chromium.launchPersistentContext(profile, {
      baseURL,
      serviceWorkers: 'allow',
      viewport: { width: 1280, height: 800 }
    });

  let browser: BrowserContext = await launch();
  await captureFromCards(browser.pages()[0] ?? (await browser.newPage()));
  await savedForOffline(browser.pages()[0]);
  await browser.close();

  browser = await launch();
  try {
    await goOffline(browser, originOf(baseURL));
    const page = browser.pages()[0] ?? (await browser.newPage());
    await page.goto('collection');
    await expectSavedCollection(page);
    await expectSavedDetail(page, 'fernlynx');
  } finally {
    await browser.close();
  }
});
