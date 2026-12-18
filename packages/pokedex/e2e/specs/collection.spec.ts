import { expect, test } from '../fixtures/test';
import type { BrowserContext, Page } from '@playwright/test';

const KEY = 'pokedex-collection';
const LEGACY_KEY = 'capturedPokemonList';

const captureButton = (page: Page, name: string) =>
  page.locator('main .pokemon-grid').getByRole('button', { name: `Capture ${name}` });
const collectionNames = (page: Page) => page.locator('main .pokemon-grid .pokemon-name');
const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), KEY);

/** Captures from the Explore grid. */
const capture = async (page: Page, names: string[]) => {
  for (const name of names) {
    await captureButton(page, name).click();
    await expect(captureButton(page, name)).toHaveAttribute('aria-pressed', 'true');
  }
};

/** Blocks requests that leave the fixture origin, like the page fixture does. */
const guard = async (context: BrowserContext, origin: string) => {
  await context.route('**/*', (route) => {
    const url = route.request().url();
    return url.startsWith('data:') || new URL(url).origin === origin
      ? route.continue()
      : route.abort('blockedbyclient');
  });
};

test.describe('collection persistence', () => {
  test('captures survive a reload, in capture order', async ({ page }) => {
    await page.goto('');
    await capture(page, ['cloudseal', 'fernlynx', 'owlumen']);
    await page.reload();
    await expect(captureButton(page, 'fernlynx')).toHaveAttribute('aria-pressed', 'true');
    await page.goto('collection');
    await expect(collectionNames(page)).toHaveText(['cloudseal', 'fernlynx', 'owlumen']);
    await expect(page.getByText('3 species')).toBeVisible();
  });

  test('captures survive a browser restart (new context, persisted storage)', async ({ page, browser, baseURL }) => {
    await page.goto('');
    await capture(page, ['ripplet', 'sparkit']);
    const state = await page.context().storageState();
    await page.context().close();

    const restarted = await browser.newContext({ storageState: state, baseURL, serviceWorkers: 'block' });
    await guard(restarted, new URL(baseURL as string).origin);
    const again = await restarted.newPage();
    await again.goto('collection');
    await expect(collectionNames(again)).toHaveText(['ripplet', 'sparkit']);
    await again.getByRole('button', { name: 'Capture ripplet' }).click();
    await expect(collectionNames(again)).toHaveText(['sparkit']);
    await again.reload();
    await expect(collectionNames(again)).toHaveText(['sparkit']);
    await restarted.close();
  });

  test('stores small records, not whole creatures', async ({ page }) => {
    await page.goto('pokemon/cloudseal');
    await page.locator('.detail-hero').getByRole('button', { name: 'Capture cloudseal' }).click();
    const value = await stored(page);
    expect(value).toMatchObject({ version: 1, entries: [{ name: 'cloudseal', id: 27 }] });
    expect(Object.keys(value.entries[0]).sort()).toEqual(['capturedAt', 'id', 'name']);
  });
});

test.describe('duplicate prevention', () => {
  test('a creature captured from its card and its detail page is kept once', async ({ page }) => {
    await page.goto('');
    await capture(page, ['cloudseal']);
    await page.goto('pokemon/cloudseal');
    const detailButton = page.locator('.detail-hero').getByRole('button', { name: 'Capture cloudseal' });
    await expect(detailButton).toHaveAttribute('aria-pressed', 'true');
    // Release and capture again from the detail page: still one entry.
    await detailButton.click();
    await expect(detailButton).toHaveAttribute('aria-pressed', 'false');
    await detailButton.click();
    await expect(detailButton).toHaveAttribute('aria-pressed', 'true');
    // Even stored duplicates (another writer, an old bug) read back as one.
    await page.evaluate((key) => {
      const value = JSON.parse(localStorage.getItem(key)!);
      value.entries.push({ ...value.entries[0] }, { name: 'cloudseal', id: 27, capturedAt: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(value));
    }, KEY);
    await page.goto('collection');
    await expect(collectionNames(page)).toHaveText(['cloudseal']);
    await expect(page.getByText('1 species')).toBeVisible();
  });

  test('two tabs capturing at once keep both captures', async ({ page }) => {
    const other = await page.context().newPage();
    // The second tab never hears the first one's writes, as if they raced.
    await other.addInitScript(() => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true));
    await page.goto('');
    await other.goto('');
    await capture(page, ['fernlynx']);
    await capture(other, ['cloudseal']);
    await page.goto('collection');
    await expect(collectionNames(page)).toHaveText(['fernlynx', 'cloudseal']);
    await other.close();
  });

  test('another tab sees captures without a reload', async ({ page }) => {
    const other = await page.context().newPage();
    await page.goto('');
    await other.goto('collection');
    await expect(other.getByRole('heading', { name: 'Nothing captured yet' })).toBeVisible();
    await capture(page, ['glimmerfin']);
    await expect(collectionNames(other)).toHaveText(['glimmerfin']);
    await other.close();
  });
});

test.describe('stored data from elsewhere', () => {
  test('a collection saved by the previous version moves over, without duplicates', async ({ page }) => {
    await page.addInitScript((key) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        key,
        JSON.stringify([
          { name: 'fernlynx', url: '/api/v2/pokemon-species/1/' },
          { id: 27, name: 'cloudseal', stats: [], moves: [] },
          { name: 'fernlynx', url: '/api/v2/pokemon-species/1/' },
          { nonsense: true }
        ])
      );
    }, LEGACY_KEY);
    await page.goto('collection');
    await expect(collectionNames(page)).toHaveText(['fernlynx', 'cloudseal']);
    await page.reload();
    await expect(collectionNames(page)).toHaveText(['fernlynx', 'cloudseal']);
    expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBeNull();
    expect((await stored(page)).entries.map((e: { name: string; id: number }) => [e.name, e.id])).toEqual([
      ['fernlynx', 1],
      ['cloudseal', 27]
    ]);
  });

  for (const [label, raw] of [
    ['a newer version', JSON.stringify({ version: 2, entries: [{ name: 'cloudseal', capturedAt: '' }] })],
    ['damaged data', '{not json']
  ]) {
    test(`a collection it cannot read (${label}) is kept, never overwritten`, async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => {
          if (!sessionStorage.getItem('seeded')) {
            sessionStorage.setItem('seeded', '1');
            localStorage.setItem(key, value);
          }
        },
        [KEY, raw]
      );
      await page.goto('collection');
      await expect(page.getByRole('heading', { name: 'Nothing captured yet' })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: 'saved by a newer version' })).toBeVisible();
      await page.goto('');
      await capture(page, ['fernlynx']);
      await page.reload();
      expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(raw);
    });
  }

  test('when storage refuses writes, captures last the visit and the page says so', async ({ page }) => {
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'pokedex-collection') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
    });
    await page.goto('');
    await capture(page, ['fernlynx']);
    await page.getByRole('link', { name: 'Collection' }).first().click();
    await expect(collectionNames(page)).toHaveText(['fernlynx']);
    await expect(page.getByRole('status').filter({ hasText: "can't be saved on this device" })).toBeVisible();
  });
});
