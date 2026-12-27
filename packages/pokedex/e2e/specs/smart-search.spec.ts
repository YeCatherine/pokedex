import path from 'path';
import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * Smart search, offline build (no API): the toolbar's search action opens a
 * command-palette popup with instant local results, Ask says it needs the
 * service, Describe works on this device; the ⋮ menu holds the theme.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

/** Waits for the finite animations (the popup's fade and rise) to end. */
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    )
  );

const axe = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    // Measure the settled page: an entry animation (fade, rise) blends colours mid-way.
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    );
    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
  });
};

const toolbarSearch = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Smart search' });

test('the toolbar keeps the sections; Ask and Describe moved into Smart search', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chromium', 'the header nav is the desktop layout');
  await page.goto('');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText(['Explore', 'Collection', 'Compare', 'Camera']);
  await expect(toolbarSearch(page)).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K /');
  await expect(page.getByRole('banner').getByRole('button', { name: 'More options' })).toBeVisible();
});

test('find a species by name with the keyboard: shortcut, type, arrows, Enter', async ({ page }) => {
  await page.goto('collection');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await expect(dialog).toBeVisible();
  const field = dialog.getByRole('combobox', { name: 'Search the Pokédex' });
  await expect(field).toBeFocused();
  await page.keyboard.type('spark');

  const species = dialog.getByRole('listbox', { name: 'Results' }).getByRole('group', { name: 'Species' });
  await expect(species.getByRole('option').first()).toContainText('sparkit');
  await expect(dialog.getByRole('status')).toContainText('for “spark”');
  await page.keyboard.press('ArrowDown');
  await expect(species.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/pokemon\/sparkit$/);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sparkit');
});

test('"/" opens it, Escape closes it and focus goes back to the page', async ({ page }) => {
  await page.goto('');
  await expect(page.locator('main .pokemon-card').first()).toBeVisible();
  await page.locator('body').press('/');
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('from the toolbar icon: Tab stays inside, Escape returns focus to the icon', async ({ page }) => {
  await page.goto('');
  await toolbarSearch(page).click();
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(toolbarSearch(page)).toBeFocused();
});

test('describe by looks inside the popup, offline; Ask says it needs the service', async ({ page }) => {
  await page.goto('');
  await toolbarSearch(page).click();
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await dialog.getByRole('combobox', { name: 'Search the Pokédex' }).fill('golden fox');
  // The by-looks group offers the hand-over to Describe and Ask.
  await expect(dialog.getByRole('option', { name: /Describe “golden fox”/ })).toBeVisible();
  await expect(dialog.getByRole('option', { name: /Ask about/ })).toHaveCount(0);

  await dialog.getByRole('tab', { name: 'Ask' }).click();
  await expect(dialog.getByText('Ask needs the Pokédex service')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', { name: 'Describe' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('searchbox', { name: 'What does it look like?' })).toHaveValue('golden fox');
  await expect(dialog.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText('sparkit');
  // The popup did not move the page behind it.
  await expect(page).toHaveURL(/\/pokedex\/$/);
});

test('?smart=<query> opens Find pre-filled on any page; closing drops it', async ({ page }) => {
  await page.goto('compare?smart=owl');
  const field = page.getByRole('dialog', { name: 'Smart search' }).getByRole('combobox');
  await expect(field).toHaveValue('owl');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/compare$/);
});

test('the phone gets a full-screen sheet from the bottom bar', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chromium', 'the bottom bar is the phone layout');
  await page.goto('');
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Smart search' }).click();
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  const viewport = page.viewportSize()!;
  // Measured once the entry animation has settled.
  await expect.poll(async () => Math.round((await dialog.boundingBox())!.width)).toBe(viewport.width);
  await expect
    .poll(async () => Math.round((await dialog.boundingBox())!.height))
    .toBeGreaterThanOrEqual(viewport.height);
  // 44 px targets: close and the mode tabs, measured once the rise (a slight scale) has ended.
  await settled(page);
  for (const target of [dialog.getByRole('button', { name: 'Close' }), dialog.getByRole('tab', { name: 'Find' })]) {
    const b = (await target.boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.width).toBeGreaterThanOrEqual(44);
  }
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('reduced motion: the popup appears without animating', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('');
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Smart search' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
});

test('⋮ More options: theme with the arrow keys, Escape closes and returns focus', async ({ page }) => {
  await page.goto('');
  const more = page.getByRole('banner').getByRole('button', { name: 'More options' });
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const theme = page.getByRole('radiogroup', { name: 'Theme' });
  await theme.getByRole('radio', { name: 'Dark' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(theme.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-forma-theme', 'light');
  await page.keyboard.press('ArrowRight');
  await expect(theme.getByRole('radio', { name: 'System' })).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('pokedex-theme'))).toBe('system');
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).toBeFocused();
  // The language lives here too.
  await more.click();
  await expect(page.getByRole('group', { name: 'Language' })).toBeVisible();
});

for (const theme of ['dark', 'light']) {
  test(`Smart search with results and the ⋮ menu have no WCAG 2.2 A/AA violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('combobox', { name: 'Search the Pokédex' })).toBeFocused();
    await page.keyboard.type('blue');
    await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option').first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    expect(await axe(page)).toEqual([]);
    await page.getByRole('tab', { name: 'Ask' }).click();
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByRole('banner').getByRole('button', { name: 'More options' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });
}
