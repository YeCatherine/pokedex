import path from 'path';
import { expect, test } from '../fixtures/adapter-test';

/**
 * Describe it, server tier, end to end: browser -> pokedex-api (GraphQL
 * `describe`) -> services/search (Python). The e2e service runs without an
 * answer model (no network, no GPU), so the page must say so and still show
 * the server's matches; grounded answers are covered by the service's tests
 * and measured with a real local model in evals/results/describe-rag.md.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

test('asking for a written answer reaches the service and degrades honestly', async ({ page, traffic }) => {
  await page.goto('describe?q=small%20green%20cat%20with%20leaf%20ears');
  const panel = page.getByRole('region', { name: 'Written answer' });
  await expect(panel).toBeVisible();
  const button = panel.getByRole('button', { name: 'Get a written answer' });
  await button.focus();
  await page.keyboard.press('Enter');

  await expect(panel.getByText(/no answer model configured/)).toBeVisible();
  await panel.getByText(/Server matches/).click();
  await expect(panel.getByRole('link').first()).toHaveText('fernlynx');
  expect(traffic.adapter).toContain('POST /graphql');

  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as { axe: { run: (n: Node, o: object) => Promise<{ violations: { id: string }[] }> } }
    ).axe;
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }
    });
    return r.violations.map((v) => v.id);
  });
  expect(violations).toEqual([]);
});
