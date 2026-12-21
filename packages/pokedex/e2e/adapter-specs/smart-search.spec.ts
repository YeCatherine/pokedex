import path from 'path';
import { expect, test } from '../fixtures/adapter-test';
import type { Page } from '@playwright/test';

/**
 * Smart search through the adapter: the Find mode adds the search
 * service's hits to the local ones, and the Agent mode streams its plan,
 * tool steps and a grounded answer (POST /agent/stream).
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

const open = async (page: Page) => {
  await page.goto('');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await expect(dialog).toBeVisible();
  return dialog;
};

test('Find adds the search service to the instant local results', async ({ page, traffic }) => {
  const dialog = await open(page);
  await dialog.getByRole('combobox', { name: 'Search the Pokédex' }).fill('fast water');
  await expect(
    dialog.getByRole('group', { name: 'From the search service' }).getByRole('option').first()
  ).toBeVisible();
  expect(traffic.adapter).toContain('POST /graphql');
  // The hand-over to Ask is offered when the build can ask.
  await expect(dialog.getByRole('option', { name: /Ask about “fast water”/ })).toBeVisible();
});

test('Agent mode: steps as they run, then a grounded answer that cites its sources', async ({ page, traffic }) => {
  const dialog = await open(page);
  await dialog.getByRole('tab', { name: 'Agent' }).click();
  await dialog.getByRole('searchbox', { name: 'Task for the agent' }).fill('fastest water creature');
  await page.keyboard.press('Enter');
  const steps = dialog.getByRole('list', { name: 'Steps' });
  await expect(steps.getByRole('listitem').first()).toBeVisible();
  const answer = dialog.getByRole('region', { name: 'Answer' });
  await expect(answer).not.toHaveAttribute('aria-busy', 'true', { timeout: 20000 });
  await expect(answer.locator('.ask-answer__text')).not.toBeEmpty();
  await expect(steps.getByRole('listitem').first()).toContainText(/Done|Failed/);
  expect(traffic.adapter).toContain('POST /agent/stream');
  // A cited source opens its page and closes the popup.
  const source = answer.getByRole('link').first();
  const name = (await source.textContent())!;
  await source.click();
  await expect(page).toHaveURL(new RegExp(`pokemon/${name}$`));
  await expect(dialog).toBeHidden();
});

for (const theme of ['dark', 'light']) {
  test(`Agent mode with an answer has no WCAG 2.2 A/AA violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    const dialog = await open(page);
    await dialog.getByRole('tab', { name: 'Agent' }).click();
    await dialog.getByRole('searchbox', { name: 'Task for the agent' }).fill('ghost creatures');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('region', { name: 'Answer' })).not.toHaveAttribute('aria-busy', 'true', {
      timeout: 20000
    });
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
