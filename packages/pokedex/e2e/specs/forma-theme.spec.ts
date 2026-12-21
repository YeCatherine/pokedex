import { expect, test } from '../fixtures/test';
import type { Locator, Page } from '@playwright/test';

/**
 * The rendered app takes its look from the vendored Forma artifact: values
 * are read from @forma/ui/tokens.json (the same release as the CSS) and
 * compared with what the browser computes, in both themes.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tokens = require('@forma/ui/tokens.json') as {
  version: string;
  themes: Record<string, Record<string, Record<string, string>>>;
};

type Mode = 'dark' | 'light';
const pokedex = (mode: Mode) => tokens.themes.pokedex[mode];

const rgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const style = (locator: Locator, property: string) =>
  locator.evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property);

const openExplore = async (page: Page, mode: Mode) => {
  await page.addInitScript((m) => localStorage.setItem('pokedex-theme', m), mode);
  await page.goto('./');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await expect(page.locator('html')).toHaveAttribute('data-forma-theme', mode);
};

test('the artifact is Forma 0.2.0', () => {
  expect(tokens.version).toBe('0.2.0');
});

for (const mode of ['dark', 'light'] as const) {
  test.describe(`${mode} theme`, () => {
    test('page, cards and type chips use the Forma pokedex tokens', async ({ page }) => {
      await openExplore(page, mode);
      const t = pokedex(mode);
      const body = page.locator('body');
      expect(await style(body, 'background-color')).toBe(rgb(t['color.canvas']));
      expect(await style(body, 'color')).toBe(rgb(t['color.text']));

      const card = page.locator('main .pokemon-card').first();
      await expect(card).toHaveClass(/\bforma-card\b/);
      expect(await style(card, 'background-color')).toBe(rgb(t['color.surface']));
      expect(await style(card, 'border-top-left-radius')).toBe(`${t['radius.card']}px`);

      const chip = card.locator('.forma-chip').first();
      await expect(chip).toBeVisible();
      expect(await style(chip, 'color')).toBe(rgb(t['color.text']));
    });

    test('buttons are Forma buttons with the accent fill and a visible focus ring', async ({ page }) => {
      await openExplore(page, mode);
      const t = pokedex(mode);
      await page.getByRole('searchbox', { name: 'Search species' }).fill('zzz');
      const more = page.getByRole('button', { name: 'Clear search' });
      await expect(more).toHaveClass(/\bforma-button\b/);
      expect(await style(more, 'border-top-left-radius')).toBe(`${t['radius.control']}px`);
      expect(parseFloat(await style(more, 'min-height'))).toBeGreaterThanOrEqual(44);

      // Keyboard focus shows the 2px focus ring in the theme's ring colour.
      await page.keyboard.press('Tab');
      await more.focus();
      expect(await style(more, 'outline-style')).toBe('solid');
      expect(await style(more, 'outline-width')).toBe('2px');
      expect(await style(more, 'outline-color')).toBe(rgb(t['color.focusRing']));

      // A primary action: the accent fill with its paired text colour.
      await page.goto('collection');
      const primary = page.getByRole('link', { name: 'Explore species' });
      await expect(primary).toHaveClass(/\bforma-button\b/);
      expect(await style(primary, 'background-color')).toBe(rgb(t['color.accent']));
      expect(await style(primary, 'color')).toBe(rgb(t['color.textOnAccent']));
    });
  });
}

test('the theme choice in ⋮ More options is a Forma control and switches every token live', async ({ page }) => {
  await openExplore(page, 'dark');
  const more = page.getByRole('banner').getByRole('button', { name: 'More options' });
  await expect(more).toHaveClass(/\bforma-icon-button\b/);
  await more.click();
  const theme = page.getByRole('radiogroup', { name: 'Theme' });
  await theme.getByRole('radio', { name: 'Light' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-forma-theme', 'light');
  expect(await style(page.locator('body'), 'background-color')).toBe(rgb(pokedex('light')['color.canvas']));
  await theme.getByRole('radio', { name: 'Dark' }).check();
  expect(await style(page.locator('body'), 'background-color')).toBe(rgb(pokedex('dark')['color.canvas']));
});
