import path from 'path';
import { expect, test } from '../fixtures/adapter-test';

/**
 * Ask the Pokédex, end to end: browser -> pokedex-api (streamed search,
 * POST /search/stream) -> services/search (Python). Keyboard only, announced results, WCAG 2.2
 * A/AA clean, and the request carries one trace id through both services.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

test('a question typed with the keyboard is understood and answered', async ({ page, traffic }) => {
  await page.goto('ask');
  // /ask is a deep link into Smart search, opened in Ask mode.
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await expect(dialog.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
  const field = page.getByRole('searchbox', { name: 'Question' });
  await field.focus();
  await page.keyboard.type('what does fernlnyx evolve into');
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status').filter({ hasText: 'match' })).toHaveText(
    '1 match for “what does fernlnyx evolve into”. Answer ready.'
  );
  await expect(page.getByRole('list', { name: 'Understood as:' }).getByRole('listitem')).toHaveText([
    'evolves from fernlynx'
  ]);
  const results = page.getByRole('list', { name: 'Matches' });
  await expect(results.getByRole('link')).toHaveText(['thornlynx']);
  await expect(page).toHaveURL(/\/ask\?q=what\+does\+fernlnyx\+evolve\+into$/);
  expect(traffic.adapter).toContain('POST /search/stream');

  await results.getByRole('link', { name: 'thornlynx' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thornlynx');
  await expect(dialog).toBeHidden();
});

test('"Ask AI" on Explore (?smart=) opens Smart search in Ask mode and answers', async ({ page }) => {
  await page.goto('?smart=fast%20water%20creatures');
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await expect(dialog.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('searchbox', { name: 'Question' })).toHaveValue('fast water creatures');
  await expect(dialog.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/smart=/);
});

test('filters in everyday words come back as a typed filter', async ({ page }) => {
  await page.goto('ask?q=fast%20water%20creatures');
  await expect(page.getByRole('list', { name: 'Understood as:' }).getByRole('listitem')).toHaveText([
    'type: water×',
    'speed at least 75×'
  ]);
  const names = await page.getByRole('list', { name: 'Matches' }).getByRole('link').allTextContents();
  expect(names.length).toBeGreaterThan(0);
});

test('the request carries one trace through the adapter and the search service', async ({ page }) => {
  const answers: string[] = [];
  page.on('response', async (response) => {
    if (!response.url().endsWith('/search/stream')) return;
    // The first event carries the matches and the trace id.
    const first = (await response.text()).split('\n\n')[0];
    expect(first.split('\n')[0]).toBe('event: hits');
    answers.push(JSON.parse(first.split('\n')[1].slice('data: '.length)).traceId);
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
      // Measure the settled popup: its entry animation (fade, rise) blends colours mid-way.
      await Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
          .map((a) => a.finished.catch(() => undefined))
      );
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
  expect(traffic.adapter.filter((r) => r === 'POST /search/stream')).toEqual([]);
});

test('smart search: a grounded answer cites its matches, with pictures', async ({ page }) => {
  await page.goto('ask?q=fastest%20water%20creature');
  const answer = page.getByRole('region', { name: 'Answer' });
  await expect(answer.locator('.ask-answer__text')).toHaveText(
    /^[a-z-]+ has the highest speed among water types \(\d+\)/
  );
  const results = page.getByRole('list', { name: 'Matches' });
  const top = (await results.getByRole('link').first().textContent())!;
  // The answer leads with the top match and links every creature it cites.
  await expect(answer.locator('.ask-answer__text')).toHaveText(new RegExp(`^${top} `));
  await expect(answer.getByRole('link').first()).toHaveText(top);
  await expect(answer).toContainText('Built from the catalogue facts');
  // Every hit carries its small picture (decorative: the name is the link).
  await expect(results.locator('img.ask-hit__img').first()).toHaveAttribute('alt', '');
});

test('smart search: remove a filter, narrow by type and refine, all kept in the URL', async ({ page }) => {
  await page.goto('ask?q=fast%20water%20creatures');
  const understood = page.getByRole('list', { name: 'Understood as:' });
  await expect(understood.getByRole('listitem')).toHaveCount(2);

  // Remove "speed at least 75" with the keyboard.
  await page.getByRole('button', { name: 'Remove filter: speed at least 75' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/[?&]min=(&|$)/);
  await expect(understood.getByRole('listitem')).toHaveText(['type: water×']);

  // Facets count types with the other filters kept; picking one replaces the type.
  const facets = page.getByRole('group', { name: 'Narrow by type' });
  await expect(facets.getByRole('button', { name: /^water \d+$/ })).toHaveAttribute('aria-pressed', 'true');
  const ember = facets.getByRole('button', { name: /^ember \d+$/ });
  const emberCount = Number((await ember.textContent())!.replace(/\D/g, ''));
  await ember.click();
  await expect(page).toHaveURL(/types=ember/);
  await expect(understood.getByRole('listitem')).toHaveText(['type: ember×']);
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('listitem')).toHaveCount(Math.min(emberCount, 12));

  // The refine panel sorts by a stat; the answer follows the edited filter.
  await page.getByText('Refine the filter').click();
  await page.getByLabel('Sort by').selectOption('attack');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/sort=attack/);
  await expect(page.getByRole('region', { name: 'Answer' }).locator('.ask-answer__text')).toHaveText(
    /has the highest attack among ember types/
  );

  // Reload keeps the edits; "Back to the question" drops them.
  await page.reload();
  await expect(understood.getByRole('listitem')).toHaveText(['type: ember×', 'highest attack first×']);
  await page.getByText('Refine the filter').click();
  await page.getByRole('button', { name: 'Back to the question' }).click();
  await expect(page).toHaveURL(/\/ask\?q=fast\+water\+creatures$/);
  await expect(understood.getByRole('listitem')).toHaveCount(2);
});

test('a new question starts from what it says, not from the last edits', async ({ page }) => {
  await page.goto('ask?q=fast%20water%20creatures&types=ember');
  await expect(page.getByRole('list', { name: 'Understood as:' }).getByRole('listitem').first()).toHaveText(
    'type: ember×'
  );
  await page.getByRole('searchbox', { name: 'Question' }).fill('ghost');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ask\?q=ghost$/);
});

/** WCAG contrast ratio of two computed rgb() colours. */
const contrast = (a: string, b: string): number => {
  const lum = (c: string) => {
    const [r, g, bl] = c
      .match(/\d+(\.\d+)?/g)!
      .slice(0, 3)
      .map(Number)
      .map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

for (const theme of ['dark', 'light']) {
  // axe skipped this pill once (text the same colour as its fill), so measure it directly.
  test(`the selected type pill keeps readable text (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('ask?q=fastest%20water%20creature');
    const pressed = page.getByRole('group', { name: 'Narrow by type' }).locator('[aria-pressed="true"]');
    await expect(pressed).toHaveText(/^water \d+$/);
    const [fg, bg] = await pressed.evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.color, s.backgroundColor];
    });
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  test(`smart search with the refine panel open has no WCAG 2.2 A/AA violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('ask?q=fastest%20water%20creature');
    await expect(page.getByRole('region', { name: 'Answer' })).toBeVisible();
    await page.getByText('Refine the filter').click();
    await page.addScriptTag({ path: AXE });
    const violations = await page.evaluate(async () => {
      // Measure the settled popup: its entry animation (fade, rise) blends colours mid-way.
      await Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
          .map((a) => a.finished.catch(() => undefined))
      );
      const result = await (window as any).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
      });
      return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
    });
    expect(violations).toEqual([]);
  });
}
