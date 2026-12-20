import { expect, test } from '../fixtures/adapter-test';
import { still } from './caption';

/** Phone-size stills for the README (no captions, no video). */
test('phone screens', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('searchbox', { name: 'Search species' })).toBeVisible();
  await still(page, 'phone-explore');

  await page.goto('ask?q=lightning%20mouse-like%20creature');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText('sparkit');
  await still(page, 'phone-ask');

  await page.goto('describe?q=yellow%20fox%20with%20static%20cheeks');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText('sparkit');
  await still(page, 'phone-describe');
});
