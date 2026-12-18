import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * Deep links on a host without SPA fallback, served the way GitHub Pages
 * (the deploy target) does: a path with no file gets 404.html with status
 * 404. The first visit must still render the right page. No service worker
 * is involved (blocked), so this is a first visit.
 */
const ROUTES: Array<{ name: string; path: string; status: number; check: (page: Page) => Promise<void> }> = [
  {
    name: 'list',
    path: '',
    status: 200,
    check: (page) => expect(page.locator('main .pokemon-grid .pokemon-card')).toHaveCount(30)
  },
  {
    name: 'filtered list',
    path: '?q=lynx&sort=name-desc',
    status: 200,
    check: (page) =>
      expect(page.locator('main .pokemon-grid .pokemon-name')).toHaveText(['thornlynx', 'grovelynx', 'fernlynx'])
  },
  {
    name: 'detail',
    path: 'pokemon/cloudseal',
    status: 404,
    check: (page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal')
  },
  {
    name: 'move',
    path: 'move/tide-slap',
    status: 404,
    check: (page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('"tide-slap" move')
  },
  {
    name: 'compare',
    path: 'compare?names=fernlynx,cloudseal',
    status: 404,
    check: (page) =>
      expect(page.getByRole('table', { name: 'Comparing fernlynx and cloudseal' }).locator('tfoot td')).toHaveText([
        /\d/,
        /\d/
      ])
  },
  {
    name: 'collection',
    path: 'collection',
    status: 404,
    check: (page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing captured yet')
  },
  {
    name: 'unknown',
    path: 'no/such/page',
    status: 404,
    check: (page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('Page Not Found')
  }
];

test.describe('first visit on a static host without SPA fallback (GitHub Pages semantics)', () => {
  for (const route of ROUTES) {
    test(`${route.name}: a direct load and a reload render the page`, async ({ page }) => {
      const failed: string[] = [];
      page.on('response', (res) => {
        // Only the document itself may be a 404; every asset must exist.
        if (res.status() >= 400 && res.request().resourceType() !== 'document')
          failed.push(`${res.status()} ${res.url()}`);
      });
      const response = await page.goto(route.path);
      expect(response!.status()).toBe(route.status);
      await route.check(page);
      await page.reload();
      await route.check(page);
      expect(failed).toEqual([]);
    });
  }

  test('a missing asset is a real 404, not the app shell', async ({ request, baseURL }) => {
    const res = await request.get(`${baseURL}assets/does-not-exist.js`);
    expect(res.status()).toBe(404);
  });
});
