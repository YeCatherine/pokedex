import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fixtures = require('../fixtures/creatures');

const STATS = ['HP', 'Attack', 'Defense', 'Special attack', 'Special defense', 'Speed'];
const statsOf = (name: string): number[] => fixtures.pokemon(name).stats.map((s: { base_stat: number }) => s.base_stat);
const table = (page: Page) => page.getByRole('table', { name: /^Comparing/ });
const columnNames = (page: Page) => table(page).locator('thead th[scope="col"] .compare-name');
const picker = (page: Page) => page.getByRole('combobox', { name: 'Add a species' });
/** Types into the searchable picker and picks the matching option. */
const add = async (page: Page, name: string) => {
  await picker(page).fill(name);
  await page.getByRole('option', { name }).click();
};

test.describe('compare', () => {
  test('a deep link compares creatures side by side in a real table', async ({ page }) => {
    await page.goto('compare?names=fernlynx,cloudseal');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Compare');
    await expect(table(page)).toHaveAccessibleName('Comparing fernlynx and cloudseal');
    await expect(columnNames(page)).toHaveText(['fernlynx', 'cloudseal']);
    await expect(table(page).locator('tbody th[scope="row"]')).toHaveText(['Types', 'Height', 'Weight', ...STATS]);

    const [a, b] = [statsOf('fernlynx'), statsOf('cloudseal')];
    for (const [i, stat] of STATS.entries()) {
      const row = table(page).getByRole('row', { name: new RegExp(`^${stat}`) });
      const cells = row.locator('td');
      await expect(cells.nth(0)).toContainText(String(a[i]));
      await expect(cells.nth(1)).toContainText(String(b[i]));
      // The highest value says so in text, not only in colour.
      // A tie between all of them marks nothing.
      await expect(row.locator('td.is-best')).toHaveCount(a[i] === b[i] ? 0 : 1);
      if (a[i] !== b[i]) await expect(row.locator('td.is-best')).toContainText(`${Math.max(a[i], b[i])}(highest)`);
    }
    // The feature's own styles ship with it (its chunk, or the remote).
    await expect(table(page)).toHaveCSS('border-collapse', 'collapse');
    await expect(table(page).locator('td.is-best').first()).not.toHaveCSS('box-shadow', 'none');
    const total = (s: number[]) => String(s.reduce((x, y) => x + y, 0));
    await expect(table(page).locator('tfoot td')).toHaveText([new RegExp(total(a)), new RegExp(total(b))]);
  });

  test('adds and removes creatures, keeping the selection in the URL', async ({ page }) => {
    await page.goto('compare?names=fernlynx');
    await add(page, 'ripplet');
    await expect(page).toHaveURL(/compare\?names=fernlynx%2Cripplet$/);
    await expect(columnNames(page)).toHaveText(['fernlynx', 'ripplet']);

    await add(page, 'sparkit');
    await expect(columnNames(page)).toHaveText(['fernlynx', 'ripplet', 'sparkit']);
    // Three is the most; the picker says why it is off.
    await expect(picker(page)).toBeDisabled();
    await expect(page.getByText('Remove one to add another (up to 3).')).toBeVisible();

    await page.getByRole('button', { name: 'Remove ripplet from the comparison' }).click();
    await expect(columnNames(page)).toHaveText(['fernlynx', 'sparkit']);
    await expect(page).toHaveURL(/compare\?names=fernlynx%2Csparkit$/);
    await page.reload();
    await expect(columnNames(page)).toHaveText(['fernlynx', 'sparkit']);
  });

  test('starts from a creature page', async ({ page }) => {
    await page.goto('pokemon/owlumen');
    await page.locator('.detail-hero').getByRole('link', { name: 'Compare' }).click();
    await expect(page).toHaveURL(/compare\?names=owlumen$/);
    await expect(columnNames(page)).toHaveText(['owlumen']);
    await expect(page.getByText('Add another species to compare.')).toBeVisible();
  });

  test('an empty comparison explains itself, and bad names are cleaned up', async ({ page }) => {
    await page.goto('compare');
    await expect(page.getByRole('heading', { name: 'Pick species to compare' })).toBeVisible();
    await page.goto('compare?names=FernLynx,fernlynx,bad name,nobody,cloudseal,ripplet');
    // Lower-cased, duplicates and invalid names dropped, at most three kept.
    await expect(page).toHaveURL(/compare\?names=fernlynx%2Cnobody%2Ccloudseal$/);
    await expect(columnNames(page)).toHaveText(['fernlynx', 'nobody', 'cloudseal']);
    await expect(table(page).locator('thead th[scope="col"]').nth(1)).toContainText('Not found');
    await page.getByRole('button', { name: 'Remove nobody from the comparison' }).click();
    await expect(columnNames(page)).toHaveText(['fernlynx', 'cloudseal']);
  });

  test('removing a creature that is still loading cancels its request', async ({ page }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    // Hold ripplet's answer until the test lets it go (after the removal).
    await page.route('**/api/v2/pokemon/ripplet', async (route) => {
      await held;
      await route.continue().catch(() => undefined);
    });
    const ripplet = page.waitForRequest('**/api/v2/pokemon/ripplet');
    await page.goto('compare?names=fernlynx,ripplet');
    const request = await ripplet;
    await expect(table(page).locator('tfoot td').nth(0)).toHaveText(/\d/);
    const failed = page.waitForEvent('requestfailed', (r) => r === request);
    await page.getByRole('button', { name: 'Remove ripplet from the comparison' }).click();
    expect((await failed).failure()?.errorText).toMatch(/ERR_ABORTED|cancel/i);
    release();
    await expect(columnNames(page)).toHaveText(['fernlynx']);
    await expect(page).toHaveURL(/compare\?names=fernlynx$/);
  });

  test('loads as its own chunk, only when opened', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname);
    });
    await page.goto('');
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
    const before = scripts.length;
    await page.getByRole('link', { name: 'Compare' }).first().click();
    await expect(page.getByRole('heading', { name: 'Pick species to compare' })).toBeVisible();
    expect(scripts.slice(before).some((path) => /\/assets\/compare-[^/]+\.js$/.test(path))).toBe(true);
  });

  test('an empty slot opens a searchable, keyboard-driven picker with small pictures', async ({ page }) => {
    await page.goto('compare');
    const slots = page.getByRole('list', { name: '0 of 3 places used' });
    await expect(slots.getByRole('button', { name: 'Add a species' })).toHaveCount(3);
    await slots.getByRole('button', { name: 'Add a species' }).first().click();
    await expect(picker(page)).toBeFocused();
    const list = page.getByRole('listbox', { name: 'Add a species' });
    await expect(list).toBeVisible();
    // Each option carries a small picture and its place in the whole list.
    const first = list.getByRole('option').first();
    await expect(first.locator('img')).toHaveAttribute('width', '32');
    await expect(first).toHaveAttribute('aria-setsize', '30');

    await page.keyboard.type('moth');
    await expect(list.getByRole('option')).toHaveText(['embermoth']);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/compare\?names=embermoth$/);
    await expect(columnNames(page)).toHaveText(['embermoth']);
    await expect(page.getByRole('list', { name: '1 of 3 places used' })).toBeVisible();
  });
});
