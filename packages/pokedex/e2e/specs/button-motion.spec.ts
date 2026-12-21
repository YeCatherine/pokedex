import { expect, test } from '../fixtures/test';

test('capture buttons respond to hover and press without retaining the press', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('');
  const button = page.getByRole('button', { name: 'Capture fernlynx' });
  await button.hover();
  await expect(button).toHaveCSS('scale', isMobile ? 'none' : '1.03');
  await expect(button).toHaveCSS('transition-property', /scale/);

  await page.mouse.down();
  await expect(button).toHaveCSS('scale', '0.95');
  await page.mouse.up();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await expect(button).toHaveCSS('scale', 'none');
});

test('reduced motion keeps keyboard activation stationary', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('');
  const button = page.getByRole('button', { name: 'Capture fernlynx' });
  await button.focus();
  await page.keyboard.down('Space');
  await expect(button).toHaveCSS('scale', 'none');
  await page.keyboard.up('Space');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
});
