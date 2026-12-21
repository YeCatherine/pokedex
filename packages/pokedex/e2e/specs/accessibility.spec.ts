import path from 'path';
import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * axe-core (WCAG 2.0, 2.1 and 2.2 A and AA, colour contrast included) on every page, in
 * both themes. Contrast is checked in the browser here because jsdom cannot
 * compute it.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

const PAGES: Array<{
  name: string;
  path: string;
  ready: (page: Page) => Promise<void>;
  setup?: (page: Page) => Promise<void>;
}> = [
  { name: 'explore', path: './', ready: (page) => expect(page.locator('main .pokemon-card')).toHaveCount(30) },
  {
    name: 'describe, with results',
    path: 'describe?q=yellow%20fox',
    ready: (page) => expect(page.getByRole('list', { name: 'Matches' }).getByRole('listitem').first()).toBeVisible()
  },
  {
    name: 'explore, no results',
    path: './',
    ready: async (page) => {
      await expect(page.locator('main .pokemon-card')).toHaveCount(30);
      await page.getByRole('searchbox', { name: 'Search species' }).fill('zzz');
      await expect(page.getByRole('heading', { name: 'No species match "zzz"' })).toBeVisible();
    }
  },
  {
    name: 'detail',
    path: 'pokemon/fernlynx',
    ready: (page) => expect(page.getByRole('heading', { name: 'Evolution' })).toBeVisible()
  },
  {
    name: 'move',
    path: 'move/prism-shard',
    ready: (page) => expect(page.locator('main .pokemon-card')).toHaveCount(3)
  },
  {
    name: 'empty collection',
    path: 'collection',
    ready: (page) => expect(page.getByRole('heading', { name: 'Nothing captured yet' })).toBeVisible()
  },
  {
    name: 'collection',
    path: 'collection',
    setup: (page) =>
      page.addInitScript(() =>
        localStorage.setItem(
          'capturedPokemonList',
          JSON.stringify([
            { id: 1, name: 'fernlynx' },
            { id: 27, name: 'cloudseal' }
          ])
        )
      ),
    ready: (page) => expect(page.locator('main .pokemon-card')).toHaveCount(2)
  },
  {
    name: 'compare',
    path: 'compare?names=fernlynx,cloudseal,ripplet',
    ready: (page) => expect(page.locator('main tfoot td')).toHaveCount(3)
  },
  {
    name: 'not found',
    path: 'no/such/page',
    ready: (page) => expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
  }
];

for (const theme of ['dark', 'light']) {
  for (const target of PAGES) {
    test(`${target.name} has no WCAG 2.2 A/AA violations in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
      await target.setup?.(page);
      await page.goto(target.path);
      await target.ready(page);
      await expect(page.locator('html')).toHaveAttribute('data-forma-theme', theme);
      await page.addScriptTag({ path: AXE });
      const violations = await page.evaluate(async () => {
        // Measure the settled page: an entry animation (fade, rise) blends colours mid-way.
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
          impact: v.impact,
          nodes: v.nodes.map((n: any) => `${n.target.join(' ')}: ${n.failureSummary}`)
        }));
      });
      expect(violations).toEqual([]);
    });
  }
}
