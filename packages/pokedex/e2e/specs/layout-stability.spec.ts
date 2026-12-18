import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * Cumulative Layout Shift on the fixture build, per page and viewport. The
 * observer is installed before any app script runs and sums every shift not
 * caused by recent input, the same way the web-vitals CLS metric does for a
 * single session window set.
 */
const CLS_BUDGET = 0.1;

const ROUTES: Array<{ name: string; path: string; ready: (page: Page) => Promise<void> }> = [
  {
    name: 'list',
    path: './',
    ready: (page) => expect(page.locator('main .pokemon-card')).toHaveCount(30)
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
    name: 'compare',
    path: 'compare?names=fernlynx,cloudseal,ripplet',
    ready: (page) => expect(page.locator('main tfoot td')).toHaveText([/\d/, /\d/, /\d/])
  }
];

declare global {
  interface Window {
    __cls: { value: number; shifts: Array<{ value: number; sources: string[] }> };
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__cls = { value: 0, shifts: [] };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as any[]) {
        if (entry.hadRecentInput) continue;
        window.__cls.value += entry.value;
        window.__cls.shifts.push({
          value: entry.value,
          sources: (entry.sources || []).map((s: any) => {
            const node = s.node as Element | null;
            return node
              ? `${node.nodeName.toLowerCase()}.${String(node.className || '')
                  .split(' ')
                  .join('.')}`
              : '?';
          })
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
});

/**
 * Waits until every image in the viewport has finished loading or failed
 * (lazy images further down do not load until scrolled to).
 */
const imagesSettled = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(() =>
          Array.from(document.images)
            .filter((img) => img.getBoundingClientRect().top < window.innerHeight)
            .every((img) => img.complete)
        ),
      { timeout: 10000 }
    )
    .toBe(true);

for (const route of ROUTES) {
  test(`${route.name} page shifts its layout by at most ${CLS_BUDGET}`, async ({ page }, testInfo) => {
    await page.goto(route.path);
    await route.ready(page);
    await imagesSettled(page);
    await page.waitForTimeout(500);
    const cls = await page.evaluate(() => window.__cls);
    await testInfo.attach('cls.json', { body: JSON.stringify(cls, null, 2), contentType: 'application/json' });
    expect(cls.value, JSON.stringify(cls.shifts)).toBeLessThanOrEqual(CLS_BUDGET);
  });

  test(`${route.name} page gives every image its size up front`, async ({ page }) => {
    await page.goto(route.path);
    await route.ready(page);
    const unsized = await page.evaluate(() =>
      Array.from(document.images)
        .filter((img) => !img.getAttribute('width') || !img.getAttribute('height'))
        .map((img) => img.getAttribute('src'))
    );
    expect(unsized).toEqual([]);
  });
}
