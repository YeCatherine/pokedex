import path from 'path';
import { expect, test } from '../fixtures/test';
import type { Page, TestInfo } from '@playwright/test';

/** The main journeys, once per theme, with a screenshot of every step. */
const shot = async (page: Page, info: TestInfo, theme: string, step: string) => {
  const dir = process.env.MATRIX_SHOTS;
  if (dir)
    await page.screenshot({ path: path.join(dir, `${info.project.name}-${theme}-${step}.png`), fullPage: false });
};
const noSidewaysScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ).toBeLessThanOrEqual(1);

for (const theme of ['dark', 'light']) {
  test(`explore, search, detail, capture, collection and compare in the ${theme} theme`, async ({ page }, info) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-forma-theme', theme);
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
    await noSidewaysScroll(page);
    await shot(page, info, theme, '1-explore');

    await page.getByRole('searchbox', { name: 'Search species' }).fill('lynx');
    await expect(page.locator('main .pokemon-card')).toHaveCount(3);
    await shot(page, info, theme, '2-search');

    await page.locator('main .pokemon-card').filter({ hasText: 'fernlynx' }).getByRole('link').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fernlynx');
    await expect(page.getByRole('heading', { name: 'Evolution' })).toBeVisible();
    await noSidewaysScroll(page);
    await shot(page, info, theme, '3-detail');

    await page
      .getByRole('button', { name: /Capture fernlynx/i })
      .first()
      .click();
    await page.goto('collection');
    await expect(page.locator('main .pokemon-card')).toHaveCount(1);
    await shot(page, info, theme, '4-collection');

    await page.goto('compare?names=fernlynx,cloudseal,ripplet');
    await expect(page.locator('main tfoot td')).toHaveCount(3);
    await noSidewaysScroll(page);
    await shot(page, info, theme, '5-compare');
  });
}
