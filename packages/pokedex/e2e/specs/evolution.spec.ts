import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
/** Distance from a saved position; within 1 CSS px allows for device-pixel snapping. */
const offBy = async (page: Page, saved: number) => Math.abs((await scrollY(page)) - saved);
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const explorer = (page: Page) => page.getByRole('region', { name: 'Evolution' });

/**
 * The list is settled: nothing loading and the card types are in. Reading a
 * position earlier would race scroll anchoring as late content lands above.
 */
const listSettled = async (page: Page) => {
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
  await expect(page.locator('main .pokemon-grid .pokemon-card__types .forma-chip').first()).toBeVisible();
  await expect(page.locator('.spotlight img').first()).toBeVisible();
};

test.describe('evolution explorer', () => {
  test('shows every branch with its condition and marks the current creature', async ({ page }) => {
    await page.goto('pokemon/ripplet');
    await expect(h1(page)).toHaveText('Ripplet');
    const stages = explorer(page).locator('.evolution-stage');
    await expect(stages).toHaveCount(2);
    await expect(stages.nth(0).locator('.pokemon-name')).toHaveText(['ripplet']);
    await expect(stages.nth(1).locator('.pokemon-name')).toHaveText(['tidewhisk', 'reefray']);
    await expect(stages.nth(1).locator('.evolution-node__condition')).toHaveText(['Level 18', 'Use tide stone']);
    // The current creature is marked and is not a link to itself.
    await expect(explorer(page).locator('[aria-current="page"]')).toHaveText(/ripplet/);
    await expect(explorer(page).getByRole('link', { name: 'ripplet' })).toHaveCount(0);
    // The hero links straight to the neighbours.
    await expect(page.locator('.evolution-neighbours').getByRole('link')).toHaveText(['tidewhisk', 'reefray']);
  });

  test('a later stage links back to what it evolves from', async ({ page }) => {
    await page.goto('pokemon/grovelynx');
    await expect(page.locator('.evolution-neighbours')).toHaveText(/Evolves from\s*thornlynx/);
    await expect(explorer(page).locator('.evolution-node__condition')).toHaveText(['Level 18', 'Level 30']);
  });

  test('browser back returns to the previous creature at the same scroll position', async ({ page }) => {
    await page.goto('pokemon/ripplet');
    const next = explorer(page).getByRole('link', { name: 'tidewhisk' });
    await next.scrollIntoViewIfNeeded();
    // Instant scroll (a wheel would start a smooth animation that outlives the click).
    await page.evaluate(() => window.scrollBy(0, 120));
    await expect.poll(() => scrollY(page)).toBeGreaterThan(200);
    const saved = await scrollY(page);

    await next.click();
    await expect(page).toHaveURL(/\/pokedex\/pokemon\/tidewhisk$/);
    await expect(h1(page)).toHaveText('Tidewhisk');
    await expect.poll(() => scrollY(page), { message: 'a new creature opens at the top' }).toBe(0);

    await page.goBack();
    await expect(h1(page)).toHaveText('Ripplet');
    await expect.poll(() => offBy(page, saved), { message: 'back restores the position' }).toBeLessThanOrEqual(1);

    await page.goForward();
    await expect(h1(page)).toHaveText('Tidewhisk');
    await expect.poll(() => scrollY(page)).toBe(0);
  });

  test('walks a chain and back through the history stack', async ({ page }) => {
    await page.goto('pokemon/fernlynx');
    for (const [link, name] of [
      ['thornlynx', 'Thornlynx'],
      ['grovelynx', 'Grovelynx']
    ]) {
      await explorer(page).getByRole('link', { name: link }).click();
      await expect(h1(page)).toHaveText(name);
    }
    for (const name of ['Thornlynx', 'Fernlynx']) {
      await page.goBack();
      await expect(h1(page)).toHaveText(name);
    }
    await expect(page).toHaveURL(/\/pokedex\/pokemon\/fernlynx$/);
  });
});

test.describe('back navigation', () => {
  test('the Back control returns to the list at the same scroll position', async ({ page }) => {
    await page.goto('');
    await listSettled(page);
    const card = page.getByRole('link', { name: 'owlumen' });
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(200);
    const saved = await scrollY(page);

    await card.click();
    await expect(h1(page)).toHaveText('Owlumen');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/pokedex\/$/);
    await expect.poll(() => offBy(page, saved)).toBeLessThanOrEqual(1);
  });

  test('on a deep link, Back leads into the app instead of off the site', async ({ page }) => {
    await page.goto('pokemon/tidewhisk');
    await expect(h1(page)).toHaveText('Tidewhisk');
    await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to Explore' }).click();
    await expect(page).toHaveURL(/\/pokedex\/?$/);
    await expect(page.getByRole('searchbox', { name: 'Search species' })).toBeVisible();
  });

  test('positions survive a reload of the list', async ({ page }) => {
    await page.goto('');
    await listSettled(page);
    await page.getByRole('link', { name: 'reefray' }).scrollIntoViewIfNeeded();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(200);
    const saved = await scrollY(page);
    await page.getByRole('link', { name: 'reefray' }).click();
    await expect(h1(page)).toHaveText('Reefray');
    await page.reload();
    await expect(h1(page)).toHaveText('Reefray');
    await page.goBack();
    await expect.poll(() => offBy(page, saved)).toBeLessThanOrEqual(1);
  });
});
