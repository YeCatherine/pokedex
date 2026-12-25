import type { BrowserContext, Page, Request } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { goOffline } from '../fixtures/offline';

/**
 * Predictable upgrades (P15c), with the real service worker and two real
 * builds on one origin: build-e2e (Build e2e-1) and build-e2e-next
 * (Build e2e-2), which the fixture server serves to a context carrying the
 * fixture-build=next cookie. A new release is offered, never forced: the
 * open app keeps running until the person accepts, then reloads once into
 * the new release with their collection and offline data intact, and
 * caches the old release left behind are gone.
 */
test.use({ serviceWorkers: 'allow' });

const SAVED = ['fernlynx', 'cloudseal'];
const OUTDATED_CACHE = 'pokedex-api-v0';

const build = (page: Page) => expect(page.locator('.app-footer')).toContainText(/Build e2e-\d/);
const controlled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15000 });
/**
 * The requests a page has in flight, from now on. Each one is a fetch the
 * release in control is still handling, and Chromium holds an accepted
 * release back until that release has none left (see pwa/updates.ts).
 */
const inFlight = (page: Page) => {
  const pending = new Set<Request>();
  page.on('request', (request) => {
    // The browser's own update check for the worker script never passes
    // through the worker, and Playwright never reports it finished.
    if (new URL(request.url()).pathname.endsWith('/service-worker.js')) return;
    pending.add(request);
  });
  page.on('requestfinished', (request) => pending.delete(request));
  page.on('requestfailed', (request) => pending.delete(request));
  return pending;
};
/**
 * The page has loaded and its requests have all finished, as for a person
 * reading the prompt. A fixed pause was not enough under load: the cards'
 * data and sprites can still be arriving after the load event, and an
 * accept made then left the new release waiting.
 */
const settled = async (page: Page, ...pending: Set<Request>[]) => {
  await page.waitForLoadState('load');
  await expect
    .poll(() => pending.flatMap((set) => [...set].map((request) => request.url())), {
      message: 'requests still in flight',
      timeout: 15000
    })
    .toEqual([]);
};
const prompt = (page: Page) => page.getByRole('status').filter({ hasText: 'A new version of the Pokédex is ready' });

const deployNext = (context: BrowserContext, origin: string) =>
  context.addCookies([{ name: 'fixture-build', value: 'next', url: origin }]);

const cacheNames = (page: Page) => page.evaluate(() => caches.keys());
const precachedScripts = (page: Page) =>
  page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith('workbox-precache'));
    const urls: string[] = [];
    for (const name of names)
      urls.push(...(await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname));
    return urls.filter((url) => /\/assets\/index-[^/]+\.js$/.test(url));
  });
const pageScript = (page: Page) =>
  page.evaluate(
    () =>
      new URL((document.querySelector('script[type="module"][src*="/assets/index-"]') as HTMLScriptElement).src)
        .pathname
  );

/** Release 1 in use: captures saved for offline, plus a cache an older release left behind. */
const useFirstRelease = async (page: Page) => {
  await page.goto('');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await controlled(page);
  await expect(page.locator('.app-footer')).toContainText('Build e2e-1');
  for (const name of SAVED)
    await page
      .getByRole('button', { name: `Capture ${name}` })
      .first()
      .click();
  await expect
    .poll(
      () =>
        page.evaluate(async (names) => {
          const missing = [];
          for (const n of names)
            if (!(await caches.match(`${location.origin}/api/v2/pokemon-species/${n}`))) missing.push(n);
          return missing;
        }, SAVED),
      { timeout: 15000 }
    )
    .toEqual([]);
  await page.evaluate(async (name) => (await caches.open(name)).put('/stale', new Response('old')), OUTDATED_CACHE);
};

test('a new release is offered, not forced; accepting reloads once into it with the collection intact', async ({
  page,
  context,
  baseURL
}) => {
  const origin = new URL(baseURL as string).origin;
  const pending = inFlight(page);
  await useFirstRelease(page);
  const firstScript = await pageScript(page);
  await expect(prompt(page)).toHaveCount(0);

  await deployNext(context, origin);
  await page.reload();
  // The new release installs in the background and waits; this page keeps release 1.
  await expect(prompt(page)).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.app-footer')).toContainText('Build e2e-1');
  await page.reload();
  await expect(page.locator('.app-footer')).toContainText('Build e2e-1');
  await expect(prompt(page)).toBeVisible({ timeout: 15000 });

  // Accept once the page has settled (as a person reading the prompt
  // would): exactly one reload, into release 2.
  await settled(page, pending);
  let loads = 0;
  page.on('load', () => (loads += 1));
  await prompt(page).getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('.app-footer')).toContainText('Build e2e-2', { timeout: 15000 });
  await page.waitForTimeout(1000);
  expect(loads).toBe(1);
  await expect(prompt(page)).toHaveCount(0);
  expect(await pageScript(page)).not.toBe(firstScript);

  // What the old release left behind is gone; what the person saved is not.
  await expect.poll(() => cacheNames(page)).not.toContain(OUTDATED_CACHE);
  expect(await precachedScripts(page)).toEqual([await pageScript(page)]);
  await page.getByRole('link', { name: 'Collection' }).first().click();
  await expect(page.locator('main .pokemon-card')).toHaveCount(SAVED.length);

  // And it still works offline after the upgrade.
  await goOffline(context, origin);
  await page.reload();
  await expect(page.locator('.app-footer')).toContainText('Build e2e-2');
  await expect(page.locator('main .pokemon-card')).toHaveCount(SAVED.length);
  await expect(page.locator('main .pokemon-card .pokemon-card__types .forma-chip').first()).toBeVisible();
  await page.locator('main .pokemon-card').filter({ hasText: 'fernlynx' }).getByRole('link').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fernlynx');
  await expect(page.locator('.load-error')).toHaveCount(0);
});

test('accepting in one tab moves every open tab to the new release', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL as string).origin;
  const pending = inFlight(page);
  await useFirstRelease(page);
  const other = await context.newPage();
  const otherPending = inFlight(other);
  await other.goto('collection');
  await expect(other.locator('.app-footer')).toContainText('Build e2e-1');

  await deployNext(context, origin);
  await page.reload();
  await expect(prompt(page)).toBeVisible({ timeout: 15000 });
  await settled(page, pending, otherPending);
  await prompt(page).getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('.app-footer')).toContainText('Build e2e-2', { timeout: 15000 });
  await expect(other.locator('.app-footer')).toContainText('Build e2e-2', { timeout: 15000 });
  await expect(other.locator('main .pokemon-card')).toHaveCount(SAVED.length);
});

test('the first install never reloads the page', async ({ page }) => {
  let loads = 0;
  page.on('load', () => (loads += 1));
  await page.goto('collection');
  await controlled(page);
  await page.waitForTimeout(1000);
  expect(loads).toBe(1);
  await expect(prompt(page)).toHaveCount(0);
  await build(page);
});
