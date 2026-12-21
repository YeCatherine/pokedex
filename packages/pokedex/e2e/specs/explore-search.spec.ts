import path from 'path';
import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * Explore's smart faceted search on the offline fixture catalogue (30
 * invented creatures; the fixture server builds their visual index, so the
 * facets and the query parser see the same creatures as the grid). Keyboard
 * only, axe-clean in both themes. The fixtures have their own types: a
 * "lightning" word means the fixtures' "spark" type.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

const cardNames = (page: Page) => page.locator('main .pokemon-grid .pokemon-name');
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search species' });
const chips = (page: Page) => page.getByRole('group', { name: 'Active filters' });

/** Presses Tab until the focused element matches, like a keyboard user would. */
const tabTo = async (page: Page, accessibleName: string, max = 40) => {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return '';
      const labelled = el.getAttribute('aria-label');
      if (labelled) return labelled;
      const id = el.id && document.querySelector(`label[for="${el.id}"]`);
      return (id ? id.textContent : el.textContent)?.trim() ?? '';
    });
    if (name === accessibleName || name.startsWith(`${accessibleName} `)) return;
  }
  throw new Error(`Tab never reached "${accessibleName}"`);
};

const axe = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    // Measure the settled page: the Filters sheet fades and rises in, and
    // mid-animation its text is part-transparent, so axe reads blended greys.
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    );
    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return result.violations.map((v: any) => ({
      id: v.id,
      nodes: v.nodes.map((n: any) => `${n.target.join(' ')}: ${n.failureSummary}`)
    }));
  });
};

test.describe('explore smart search', () => {
  test('reads the query into removable facets and ranks the remaining words', async ({ page }) => {
    await page.goto('./');
    await expect(cardNames(page)).toHaveCount(30);
    await search(page).focus();
    await page.keyboard.type('lightning beetle-like creature');
    await expect(page).toHaveURL(/\?q=lightning\+beetle-like\+creature$/);
    await expect(chips(page)).toContainText('Understood as:');
    await expect(chips(page)).toContainText('Type: Spark');
    await expect(chips(page)).toContainText('Looks like: beetle');
    await expect(cardNames(page).first()).toHaveText('voltbug');
    await expect(page.getByLabel('Sort')).toHaveValue('relevance');

    // Remove the interpreted type with the keyboard: its word leaves the query.
    await tabTo(page, 'Remove Type: Spark');
    await page.keyboard.press('Enter');
    await expect(search(page)).toHaveValue('beetle-like creature');
    await expect(chips(page)).not.toContainText('Type: Spark');
    await expect(cardNames(page).first()).toHaveText('voltbug');
  });

  test('names, numbers and "gen 1 water" still work', async ({ page }) => {
    await page.goto('./?q=spar');
    await expect(cardNames(page).first()).toHaveText('sparkit');
    await page.goto('./?q=%2360');
    await expect(cardNames(page)).toHaveText(['reefray']);
    await page.goto('./?q=gen%201%20water');
    await expect(chips(page)).toContainText('Generation: Gen 1 · Kanto');
    await expect(chips(page)).toContainText('Type: Water');
    await expect(cardNames(page)).toHaveText(['ripplet', 'tidewhisk', 'cloudseal', 'glimmerfin', 'reefray']);
  });

  test('facets, counts and the URL survive a reload and a round trip', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the facet panel sits beside the results on wide screens; phones use the sheet');
    await page.goto('./');
    await expect(cardNames(page)).toHaveCount(30);
    const panel = page.getByRole('complementary', { name: 'Filters' });
    await expect(panel.getByRole('checkbox', { name: 'Water 5' })).toBeVisible();

    await panel.getByRole('checkbox', { name: 'Blue 8' }).focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/\?color=blue$/);
    await expect(cardNames(page)).toHaveCount(8);
    // Type counts now apply the colour; colour counts still ignore it.
    await expect(panel.getByRole('checkbox', { name: 'Water 4' })).toBeVisible();
    await expect(panel.getByRole('checkbox', { name: 'Crystal 3' })).toBeVisible();
    await expect(panel.getByRole('checkbox', { name: 'Red 5' })).toBeVisible();

    await panel.getByRole('checkbox', { name: /^Crystal/ }).focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/\?color=blue&type=crystal$/);
    await expect(cardNames(page)).toHaveText(['frostfawn', 'glimmerfin', 'crystalram']);
    await expect(page.getByRole('status').filter({ hasText: 'species' })).toHaveText('3 species');

    await page.reload();
    await expect(cardNames(page)).toHaveText(['frostfawn', 'glimmerfin', 'crystalram']);
    await expect(panel.getByRole('checkbox', { name: /^Crystal/ })).toBeChecked();
    await page
      .locator('main .pokemon-grid .pokemon-card')
      .filter({ hasText: 'glimmerfin' })
      .click({ position: { x: 40, y: 80 } });
    await expect(page).toHaveURL(/pokemon\/glimmerfin$/);
    await page.goBack();
    await expect(page).toHaveURL(/\?color=blue&type=crystal$/);
    await expect(cardNames(page)).toHaveText(['frostfawn', 'glimmerfin', 'crystalram']);

    await chips(page).getByRole('button', { name: 'Clear all' }).focus();
    await page.keyboard.press('Enter');
    await expect(cardNames(page)).toHaveCount(30);
    await expect(page).toHaveURL(/\/pokedex\/$/);
  });

  test('on a phone, Filters opens a sheet: focus stays inside, Escape closes and focus returns', async ({
    page,
    isMobile
  }) => {
    test.skip(!isMobile, 'the sheet is the phone layout');
    await page.goto('./?gen=1');
    const button = page.getByRole('button', { name: 'Filters (1)' });
    await button.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await sheet.getByRole('checkbox', { name: /^Ember/ }).focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/\?gen=1&type=ember$/);
    await expect(sheet.getByRole('button', { name: 'Show 5 species' })).toBeVisible();
    for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeFocused();
    await expect(cardNames(page)).toHaveCount(5);
  });

  for (const theme of ['dark', 'light']) {
    test(`facets, chips and the sheet have no WCAG 2.2 A/AA violations in the ${theme} theme`, async ({
      page,
      isMobile
    }) => {
      await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
      await page.goto('./?q=lightning%20beetle-like&color=yellow');
      await expect(cardNames(page).first()).toHaveText('voltbug');
      await expect(page.locator('html')).toHaveAttribute('data-forma-theme', theme);
      if (isMobile) {
        await page.getByRole('button', { name: /^Filters/ }).click();
        await expect(page.getByRole('dialog', { name: 'Filters' })).toBeVisible();
      }
      expect(await axe(page)).toEqual([]);
    });
  }

  test('"Ask AI" opens the Smart search popup with the query (?smart=)', async ({ page }) => {
    await page.goto('./?q=red%20moth-like');
    await expect(chips(page)).toContainText('Colour: Red');
    await expect(page.getByRole('heading', { name: /AI answer/ })).toHaveCount(0);
    const ask = page.getByRole('link', { name: 'Ask AI about “red moth-like”' });
    await ask.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/[?&]smart=red\+moth-like/);
  });
});
