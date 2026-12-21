import path from 'path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/adapter-test';

/**
 * Ops, end to end: questions asked on the Ask page go browser -> pokedex-api
 * -> services/search, and the Ops page (GET /ops/summary) shows them moving
 * the numbers: requests per stage in the search service, the API's own
 * route latency. Values are text in tables; WCAG 2.2 A/AA clean in both themes.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');
const QUESTIONS = ['fast water creatures', 'what does fernlynx evolve into', 'strongest ember creature'];

const axeViolations = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
  });
};

/** The Requests cell of a row in one of the Ops tables; 0 when the row is not there yet. */
const requests = async (page: Page, table: string, row: RegExp): Promise<number> => {
  const found = page.getByRole('table', { name: table }).getByRole('row', { name: row });
  if ((await found.count()) === 0) return 0;
  return Number(((await found.getByRole('cell').first().textContent()) ?? '').replace(/,/g, ''));
};

const openOps = async (page: Page) => {
  await page.goto('ops');
  await expect(page.getByRole('heading', { level: 1, name: 'Ops' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Search latency by stage' })).toBeVisible();
};

const ask = async (page: Page, q: string) => {
  await page.goto(`ask?q=${encodeURIComponent(q)}`);
  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText(/Answer ready\.$/);
};

test('questions asked on Ask move the numbers on Ops', async ({ page, traffic }) => {
  // Self-contained: make the first traffic here, so the tables exist even
  // when this spec runs alone on fresh servers.
  await ask(page, 'ghost creatures');
  await openOps(page);
  const searchBefore = await requests(page, 'Search latency by stage', /^Whole request/);
  const routeBefore = await requests(page, 'API latency by route', /^Ask stream/);
  expect(searchBefore).toBeGreaterThanOrEqual(1);

  for (const q of QUESTIONS) await ask(page, q);

  // Reopen Ops until the search service and the API have counted them all.
  await expect
    .poll(
      async () => {
        await openOps(page);
        return {
          search: (await requests(page, 'Search latency by stage', /^Whole request/)) >= searchBefore + QUESTIONS.length,
          retrieval: (await requests(page, 'Search latency by stage', /^Retrieval/)) >= QUESTIONS.length + 1,
          route: (await requests(page, 'API latency by route', /^Ask stream/)) >= routeBefore + QUESTIONS.length
        };
      },
      { timeout: 15000, intervals: [250, 500, 1000] }
    )
    .toEqual({ search: true, retrieval: true, route: true });
  // Every latency is text with its unit.
  const p95 = page.getByRole('table', { name: 'Search latency by stage' }).getByRole('row', { name: /^Whole request/ });
  await expect(p95.getByRole('cell').nth(2)).toHaveText(/^\d+(\.\d+)? (ms|s)$/);
  // Without SEARCH_ANSWER_LLM the answers are the facts: no model, $0.
  await expect(
    page.getByRole('table', { name: 'Who wrote the answers' }).getByRole('row', { name: /^Facts \(no model\)/ })
  ).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Cost per request' })).toContainText('$0');
  await expect(page.getByText('OK:', { exact: true }).or(page.getByText('Note:', { exact: true }))).toBeVisible();
  expect(traffic.adapter).toContain('GET /ops/summary');
});

test('Refresh now and the auto-refresh switch work from the keyboard', async ({ page, traffic }) => {
  await openOps(page);
  const polls = () => traffic.adapter.filter((r) => r === 'GET /ops/summary').length;
  const toggle = page.getByRole('button', { name: 'Auto-refresh every 5 s' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Auto-refresh is off. Use Refresh now.')).toBeVisible();

  const before = polls();
  await page.getByRole('button', { name: 'Refresh now' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Numbers updated' })).toHaveText(
    /^Numbers updated at \d\d:\d\d:\d\d\.$/
  );
  expect(polls()).toBe(before + 1);
});

test('with reduced motion the page waits for Refresh now', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openOps(page);
  await expect(page.getByRole('button', { name: 'Auto-refresh every 5 s' })).toHaveAttribute('aria-pressed', 'false');
});

for (const theme of ['dark', 'light']) {
  test(`Ops with traffic has no WCAG 2.2 A/AA violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await ask(page, 'ghost creatures');
    await openOps(page);
    await expect(page.getByRole('list', { name: 'Key numbers' }).getByRole('listitem')).toHaveCount(9);
    expect(await axeViolations(page)).toEqual([]);
  });
}
