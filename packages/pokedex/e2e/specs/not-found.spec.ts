import { expect, test } from '../fixtures/test';

test.describe('unknown route', () => {
  test('shows the not-found page with a way home', async ({ page }) => {
    await page.goto('does-not-exist/at/all');
    await expect(page.getByRole('heading', { level: 1, name: 'Page Not Found' })).toBeVisible();
    await page.locator('main').getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/pokedex\/?$/); // router basename renders "/" as /pokedex
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  });

  test('known routes do not show the not-found page', async ({ page }) => {
    await page.goto('pokemon/fernlynx');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My name is "Fernlynx"');
    await expect(page.getByText('Page Not Found')).toHaveCount(0);
  });
});
