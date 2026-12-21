import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/test';

/** Waits until every image on the page has finished loading (or failed). */
const settle = async (page: Page) => {
  // Lazy images load only near the viewport: walk the page once, then go back up.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 50));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
  await page.evaluate(() => document.fonts.ready);
};

const shot = async (page: Page, name: string) => {
  await settle(page);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
};

test.describe('pages', () => {
  test('catalog', async ({ page }) => {
    await page.goto('');
    await expect(page.getByRole('heading', { name: 'All species 30' })).toBeVisible();
    await shot(page, 'catalog');
  });

  test('catalog, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('');
    await expect(page.getByRole('heading', { name: 'All species 30' })).toBeVisible();
    await shot(page, 'catalog-dark');
  });

  test('species detail', async ({ page }) => {
    await page.goto('pokemon/fernlynx');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, 'detail');
  });

  test('compare', async ({ page }) => {
    await page.goto('compare?names=fernlynx,cloudseal');
    await expect(page.getByRole('table', { name: /^Comparing/ })).toBeVisible();
    await shot(page, 'compare');
  });

  test('move', async ({ page }) => {
    await page.goto('move/prism-shard');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, 'move');
  });

  test('not found', async ({ page }) => {
    await page.goto('nowhere-at-all');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, 'not-found');
  });

  test('smart search', async ({ page }) => {
    await page.goto('');
    await expect(page.getByRole('heading', { name: 'All species 30' })).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('combobox', { name: 'Search the Pokédex' })).toBeFocused();
    await page.keyboard.type('blue');
    const results = page.getByRole('listbox', { name: 'Results' });
    await expect(results.getByRole('option').first()).toBeVisible();
    // The page behind keeps its lazy sprites below the fold; only the popup's own need to load.
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll<HTMLImageElement>('[role="dialog"] img')).every((img) => img.complete)
    );
    // The popup over the page, as people see it (not the whole scrolled page).
    await expect(page).toHaveScreenshot('smart-search.png', { animations: 'disabled' });
  });
});
