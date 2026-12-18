import path from 'path';
import { expect, test } from '../fixtures/adapter-test';

/**
 * Ask the Pokédex, end to end: browser -> pokedex-api (GraphQL search) ->
 * services/search (Python). Keyboard only, announced results, WCAG 2.2
 * A/AA clean, and the request carries one trace id through both services.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

test('a question typed with the keyboard is understood and answered', async ({ page, traffic }) => {
  await page.goto('ask');
  await expect(page.getByRole('heading', { level: 1, name: 'Ask the Pokédex' })).toBeVisible();
  const field = page.getByRole('searchbox', { name: 'Question' });
  await field.focus();
  await page.keyboard.type('what does fernlnyx evolve into');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText(
    '1 match for “what does fernlnyx evolve into”'
  );
  await expect(page.getByText('Understood as: evolves from fernlynx')).toBeVisible();
  const results = page.getByRole('list', { name: 'Matches' });
  await expect(results.getByRole('link')).toHaveText(['thornlynx']);
  await expect(page).toHaveURL(/\/ask\?q=what\+does\+fernlnyx\+evolve\+into$/);
  expect(traffic.adapter).toContain('POST /graphql');

  await results.getByRole('link', { name: 'thornlynx' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thornlynx');
});

test('filters in everyday words come back as a typed filter', async ({ page }) => {
  await page.goto('ask?q=fast%20water%20creatures');
  await expect(page.getByText('Understood as: type: water · speed at least 75')).toBeVisible();
  const names = await page.getByRole('list', { name: 'Matches' }).getByRole('link').allTextContents();
  expect(names.length).toBeGreaterThan(0);
});

test('the request carries one trace through the adapter and the search service', async ({ page }) => {
  const answers: string[] = [];
  page.on('response', async (response) => {
    if (response.url().endsWith('/graphql') && response.request().postData()?.includes('query Ask')) {
      answers.push((await response.json()).data.search.traceId);
    }
  });
  await page.goto('ask?q=ghost');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toBeVisible();
  await expect.poll(() => answers.length).toBe(1);
  expect(answers[0]).toMatch(/^[0-9a-f]{32}$/);
});

for (const theme of ['dark', 'light']) {
  test(`the Ask page with answers has no WCAG 2.2 A/AA violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('ask?q=fast%20water%20creatures');
    await expect(page.getByRole('list', { name: 'Matches' })).toBeVisible();
    await page.addScriptTag({ path: AXE });
    const violations = await page.evaluate(async () => {
      const result = await (window as any).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
      });
      return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
    });
    expect(violations).toEqual([]);
  });
}

test('an empty question keeps focus in the field instead of searching', async ({ page, traffic }) => {
  await page.goto('ask');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByRole('searchbox', { name: 'Question' })).toBeFocused();
  expect(traffic.adapter.filter((r) => r === 'POST /graphql')).toEqual([]);
});
