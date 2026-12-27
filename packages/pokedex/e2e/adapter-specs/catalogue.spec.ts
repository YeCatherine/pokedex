import path from 'path';
import { expect, test } from '../fixtures/adapter-test';

/**
 * Your data (bring your own catalogue), end to end: browser -> pokedex-api
 * (POST /catalogues, POST /catalogues/:id/search/stream) -> services/search
 * (Python), on the invented outdoor-gear shop. Keyboard only, announced
 * results, WCAG 2.2 A/AA clean in both themes.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');
const SAMPLES = path.join(__dirname, '../../../../services/search/data/samples');

const axeViolations = async (page: import('@playwright/test').Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
  });
};

test('upload the sample shop and ask it a question, keyboard only', async ({ page, traffic }) => {
  await page.goto('data');
  await expect(page.getByRole('heading', { level: 1, name: 'Your data' })).toBeVisible();
  await page.getByRole('button', { name: 'Try the sample shop' }).focus();
  await page.keyboard.press('Enter');

  // The summary takes focus once the file is read.
  const summary = page.getByRole('heading', { level: 2, name: 'outdoor-gear' });
  await expect(summary).toBeFocused();
  await expect(page.getByText('60 rows, 60 searchable, no problems.')).toBeVisible();
  await expect(page.getByLabel('Role of column price_eur')).toHaveValue('numeric');
  await expect(page.getByLabel('Role of column category')).toHaveValue('categorical');
  await expect(page).toHaveURL(/\/data\?c=c[0-9a-f]{15}$/);

  await page.getByRole('searchbox', { name: 'Question about outdoor-gear' }).focus();
  await page.keyboard.type('tents under 200');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText(
    '4 matches for “tents under 200”. Answer ready.'
  );
  await expect(page.getByRole('list', { name: 'Understood as:' }).getByRole('listitem')).toHaveText([
    'category: tent',
    'price_eur at most 200'
  ]);
  const matches = page.getByRole('list', { name: 'Matches' }).getByRole('listitem');
  await expect(matches).toHaveCount(4);
  for (const text of await matches.allTextContents()) {
    const price = Number(/price_eur (\d+)/.exec(text)![1]);
    expect(price).toBeLessThanOrEqual(200);
    expect(text).toContain('tent');
  }
  const answer = page.getByRole('region', { name: 'Answer' });
  await expect(answer).toContainText('Built from the catalogue facts');
  await expect(answer.locator('.ask-answer__text')).toHaveText(/^Matches for category tent, price_eur at most 200: /);
  // A source link goes to its match on the page.
  const source = answer.getByRole('link').first();
  await source.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#match-TN-/);

  expect(traffic.adapter).toContain('POST /catalogues');
  expect(traffic.adapter.some((r) => /^POST \/catalogues\/c[0-9a-f]{15}\/search\/stream$/.test(r))).toBe(true);

  // A reload asks the server for the catalogue again and keeps the question.
  await page.reload();
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByText('Upload the file again to change how its columns are read.')).toBeVisible();
});

test('a file with bad rows lists each problem, and the mapping can be changed', async ({ page }) => {
  await page.goto('data');
  await page.getByLabel('CSV or JSON file').setInputFiles(path.join(SAMPLES, 'outdoor-gear-with-errors.csv'));
  await page.getByRole('button', { name: 'Upload', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: 'outdoor-gear-with-errors' })).toBeFocused();
  await expect(page.getByText('6 rows, 4 searchable, 3 problems (listed below).')).toBeVisible();
  const problems = page.getByRole('table', { name: 'Problems by row' }).getByRole('row');
  await expect(problems).toHaveText([
    /^RowColumnProblemResult$/,
    /^2nameThe name is missing\.Left out$/,
    /^3weight_kg'about 0\.1' is not a number; left empty\.Kept$/,
    /^4skuDuplicate id 'GX-1': row 1 has it already\.Left out$/
  ]);

  // Read the price as text instead of a number: it no longer filters.
  const role = page.getByLabel('Role of column price_eur');
  await role.focus();
  await role.selectOption('text');
  await page.getByRole('button', { name: 'Apply mapping' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('The mapping you chose.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Role of column price_eur')).toHaveValue('text');
});

test('a mapping without a name column is refused on the page', async ({ page, traffic }) => {
  await page.goto('data');
  await page.getByRole('button', { name: 'Try the sample shop' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'outdoor-gear' })).toBeFocused();
  const uploads = traffic.adapter.filter((r) => r === 'POST /catalogues').length;
  await page.getByLabel('Role of column name').selectOption('text');
  await page.getByRole('button', { name: 'Apply mapping' }).click();
  await expect(page.getByRole('region', { name: 'How the columns were read' }).getByRole('alert')).toHaveText(
    'Choose exactly one Name column.'
  );
  expect(traffic.adapter.filter((r) => r === 'POST /catalogues').length).toBe(uploads);
});

test('every section, Your data and Ops included, can be reached in the bottom bar on a phone', async ({
  page
}, info) => {
  test.skip(info.project.name !== 'mobile-chromium', 'the bottom bar is the phone layout');
  await page.goto('data');
  const bar = page.getByRole('navigation', { name: 'Sections' });
  const links = bar.getByRole('link');
  // Ask and Describe live in Smart search, the bar's search action next to Explore.
  await expect(links).toHaveText(['Explore', 'Nearby', 'Collection', 'Compare', 'Camera', 'Your data', 'Ops']);
  const tabs = bar.locator('a, button');
  await expect(tabs.nth(1)).toHaveAccessibleName('Smart search');
  // Tab along the bar: each tab scrolls into view as it takes focus.
  await tabs.first().focus();
  for (let i = 0; i < 7; i++) {
    if (i > 0) await page.keyboard.press('Tab');
    await expect(tabs.nth(i)).toBeFocused();
    await expect(tabs.nth(i)).toBeInViewport({ ratio: 0.9 });
  }
  await expect(bar.getByRole('link', { name: 'Your data' })).toHaveAttribute('aria-current', 'page');
});

for (const theme of ['dark', 'light']) {
  test(`Your data with an answer, the mapping and row problems has no WCAG 2.2 A/AA violations (${theme})`, async ({
    page
  }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('data');
    await page.getByLabel('CSV or JSON file').setInputFiles(path.join(SAMPLES, 'outdoor-gear-with-errors.csv'));
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Problems by row' })).toBeVisible();
    await page.getByRole('searchbox', { name: /^Question about/ }).fill('lantern');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Answer' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
  });
}
