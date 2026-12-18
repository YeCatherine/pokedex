import { expect, test } from '../fixtures/test';

test.describe('move page', () => {
  test('shows move details and the creatures that learn it', async ({ page }) => {
    await page.goto('move/prism-shard');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('"prism-shard" move');
    await expect(page.locator('.move-effect')).toHaveText('Fires a shard of crystal that splits light into colours.');
    await expect(page.locator('.move-power')).toHaveText('80');
    await expect(page.getByRole('heading', { name: 'Learned by' })).toBeVisible();
    await expect(page.locator('main .pokemon-card .pokemon-name')).toHaveText([
      'frostfawn',
      'glimmerfin',
      'crystalram'
    ]);
  });

  test('related creature opens its detail page', async ({ page }) => {
    await page.goto('move/prism-shard');
    await page
      .locator('main .pokemon-card')
      .filter({ hasText: 'glimmerfin' })
      .getByRole('link', { name: 'glimmerfin' })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Glimmerfin');
  });
});
