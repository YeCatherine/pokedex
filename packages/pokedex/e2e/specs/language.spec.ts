import path from 'path';
import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * The language switcher, keyboard only: Tab to the toolbar's ⋮ More options,
 * ArrowDown opens it on the language, choose Deutsch by typing, and the page (chrome and creature names) follows, survives a
 * reload and sets <html lang>. Creature names come from the fixture server's
 * species-names.json (scripts/speciesNames.cjs --fixtures): "Fernlynx (de)".
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

const tabTo = async (page: Page, selector: string) => {
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) return;
  }
  throw new Error(`Tab never reached ${selector}`);
};

const axeViolations = (page: Page) =>
  page.addScriptTag({ path: AXE }).then(() =>
    page.evaluate(async () => {
      const result = await (window as any).axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
      });
      return result.violations.map((v: any) => ({ id: v.id, nodes: v.nodes.map((n: any) => n.target.join(' ')) }));
    })
  );

test('choosing Deutsch with the keyboard translates the page and is remembered', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('link', { name: 'View details' })).toBeVisible();

  // ⋮ More options holds the language: ArrowDown opens it and focuses the switcher.
  await tabTo(page, '.more-menu__button');
  await expect(page.getByRole('button', { name: 'More options' })).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowDown');
  const switcher = page.getByRole('combobox', { name: 'Language' });
  await expect(switcher).toBeFocused();
  await expect(switcher.locator('option')).toHaveText([
    'English',
    'Deutsch',
    'Français',
    'Español',
    'Italiano',
    '日本語',
    '한국어',
    '简体中文'
  ]);

  // Type-ahead on a focused native select picks the matching option.
  await page.keyboard.type('Deu');

  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  const sprache = page.getByRole('combobox', { name: 'Sprache' });
  await expect(sprache).toHaveValue('de');
  await expect(page.getByRole('link', { name: 'Details ansehen' })).toBeVisible();
  await expect(page.getByText('Noch nicht gefangen')).toBeVisible();
  await expect(page.locator('.spotlight__name')).toHaveText(/ \(de\)$/);
  await expect(page.getByRole('link', { name: 'Fernlynx (de)' })).toBeVisible();

  // The sections speak German too: the header's on a desktop, the bottom bar's on a phone.
  await expect(
    page
      .getByRole('navigation', { name: /^(Hauptmenü|Bereiche)$/ })
      .getByRole('link', { name: 'Entdecken' })
      .filter({ visible: true })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Weitere Optionen' })).toBeFocused();

  await page.reload();
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await tabTo(page, '.more-menu__button');
  await page.keyboard.press('ArrowDown');
  await expect(sprache).toHaveValue('de');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Details ansehen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Fernlynx (de)' })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // The detail page follows too, reached from the keyboard.
  await page.getByRole('link', { name: 'Fernlynx (de)' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/pokemon\/fernlynx$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fernlynx (de)');
  await expect(page.getByRole('heading', { name: 'Basiswerte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entwicklung' })).toBeVisible();
  await expect(page.locator('.evolution .pokemon-name')).toHaveText([
    'Fernlynx (de)',
    'Thornlynx (de)',
    'Grovelynx (de)'
  ]);
  await expect(page.getByRole('table', { name: 'Basiswerte von Fernlynx (de)' })).toBeAttached();
  expect(await axeViolations(page)).toEqual([]);
});

test('in Deutsch the fixture creatures keep their own names, never the real catalogue’s', async ({ page, request }) => {
  // The fixture server owns the names table of the fixture catalogue, and a
  // dev server on another port (pnpm dev:offline) may fetch it too.
  const table = await request.get('/fixtures/species-names.json');
  expect(table.ok()).toBe(true);
  expect(table.headers()['access-control-allow-origin']).toBe('*');
  const body = await table.json();
  expect(body.version).toBe(1);
  expect(body.languages).toEqual(['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans']);
  expect(body.names['33']).toEqual(expect.arrayContaining(['Glimmerfin (de)']));

  const loaded: string[] = [];
  page.on('request', (req) => {
    if (/species-names\.json$/.test(req.url())) loaded.push(new URL(req.url()).pathname);
  });
  await page.goto('pokemon/cloudseal');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal');
  await page.getByRole('banner').getByRole('button', { name: 'More options' }).click();
  await page.locator('select[name="languages"]').selectOption('de');
  // #27 is Sandan in the real table; the fixture's own name wins.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal (de)');
  expect(loaded).toEqual(['/fixtures/species-names.json']);

  await page.goto('pokemon/glimmerfin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Glimmerfin (de)');
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/Nidorino/);
});
