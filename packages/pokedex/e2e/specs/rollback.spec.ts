import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { goOffline } from '../fixtures/offline';

/**
 * Rollback rehearsal (docs/rollback.md), with the real service worker and
 * two real builds on one origin. Release e2e-2 is live and in use; it turns
 * out bad, so the previous good build (e2e-1) is deployed again. People on
 * the bad release are offered the good one, move to it on Reload, and keep
 * their collection, online and offline.
 */
test.use({ serviceWorkers: 'allow' });

const SAVED = ['fernlynx', 'cloudseal'];
const footer = (page: Page) => page.locator('.app-footer');
const prompt = (page: Page) => page.getByRole('status').filter({ hasText: 'A new version of the Pokédex is ready' });
const controlled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15000 });

test('rolling back to the previous build reaches installed users with their collection intact', async ({
  page,
  context,
  baseURL
}) => {
  const origin = new URL(baseURL as string).origin;
  // The bad release (e2e-2) is live.
  await context.addCookies([{ name: 'fixture-build', value: 'next', url: origin }]);
  await page.goto('');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await controlled(page);
  await expect(footer(page)).toContainText('Build e2e-2');
  for (const name of SAVED)
    await page
      .getByRole('button', { name: `Capture ${name}` })
      .first()
      .click();
  await expect
    .poll(
      () =>
        page.evaluate(async (names) => {
          const missing = [];
          for (const n of names)
            if (!(await caches.match(`${location.origin}/api/v2/pokemon-species/${n}`))) missing.push(n);
          return missing;
        }, SAVED),
      { timeout: 15000 }
    )
    .toEqual([]);

  // Roll back: the good build (e2e-1) is deployed again.
  await context.clearCookies();
  await page.reload();
  await expect(prompt(page)).toBeVisible({ timeout: 15000 });
  await page.waitForLoadState('load');
  await page.waitForTimeout(500);
  await prompt(page).getByRole('button', { name: 'Reload' }).click();
  await expect(footer(page)).toContainText('Build e2e-1', { timeout: 15000 });

  await page.getByRole('link', { name: 'Collection' }).first().click();
  await expect(page.locator('main .pokemon-card')).toHaveCount(SAVED.length);
  await goOffline(context, origin);
  await page.reload();
  await expect(footer(page)).toContainText('Build e2e-1');
  await expect(page.locator('main .pokemon-card')).toHaveCount(SAVED.length);
});
