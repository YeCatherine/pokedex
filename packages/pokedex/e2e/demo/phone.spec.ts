import { expect, test } from '@playwright/test';
import { still } from './caption';

/** Phone-size stills for the README (no captions, no video). */
test('phone screens', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('searchbox', { name: 'Search species' })).toBeVisible();
  await still(page, 'phone-explore');

  await page.goto('ask?q=lightning%20mouse-like%20creature');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link', { name: /pikachu/i })).toBeVisible();
  await still(page, 'phone-ask');

  await page.goto('describe?q=fire%20lizard%20with%20a%20flame%20on%20its%20tail');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText(/charmander/i);
  await still(page, 'phone-describe');
});
