import { axeViolations, cachedSprite, expect, screenshot, test } from './helpers';

test.use({ serviceWorkers: 'allow' });

test('"Who is this?" finds the species in a photo, keyboard only, then again offline', async ({ page, context }) => {
  await page.goto('camera?mode=who');
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });

  await expect(page.getByRole('heading', { level: 1, name: 'Camera' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Who is this?' })).toHaveAttribute('aria-selected', 'true');
  expect(await axeViolations(page)).toEqual([]);

  // Opt in by keyboard: Tab to the download button, Enter.
  const download = page.getByRole('button', { name: /Download model \(118 MB\)/ });
  await download.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-model-state="ready"]')).toBeVisible({ timeout: 120_000 });

  // A HOME render of Pikachu: not the official artwork the index was built from.
  const photo = cachedSprite('other/home/25.png');
  await page.getByLabel('Take or choose a photo').setInputFiles(photo);
  const results = page.getByRole('list', { name: 'Closest matches' });
  await expect(results.locator('[data-species-id]').first()).toHaveAttribute('data-species-id', '25');
  await expect(results.getByRole('link').first()).toHaveText('pikachu');
  await expect(page.locator('.camera-status')).toContainText('Closest matches, best first');
  expect(await axeViolations(page)).toEqual([]);
  await screenshot(page, 'who-results');

  // Offline: the page, the worker, the index and the model all come from caches.
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-model-state="ready"]')).toBeVisible({ timeout: 120_000 });
  await page.getByLabel('Take or choose a photo').setInputFiles(cachedSprite('other/home/4.png'));
  await expect(results.locator('[data-species-id]').first()).toHaveAttribute('data-species-id', '4');
  await context.setOffline(false);
});
