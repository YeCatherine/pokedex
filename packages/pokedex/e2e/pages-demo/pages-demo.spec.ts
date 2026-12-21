import path from 'path';
import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The static live demo (build-pages/) on a host that behaves like GitHub
 * Pages at /pokedex-monorepo/: no API server, no SPA fallback (deep links
 * boot from 404.html), and nothing may come from any other host. Run with
 * `pnpm e2e:pages-demo`. PAGES_DEMO_SCREENSHOT=1 also writes the README's
 * screenshot of the tour (docs/demo/pages-demo-tour.png).
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');
const SCREENSHOT = path.resolve(__dirname, '../../../../docs/demo/pages-demo-tour.png');
const TOUR_KEY = 'pokedex.demoTour';
/** The served path, as in playwright.pages-demo.config.ts. */
const BASE = (process.env.PUBLIC_BASE || '/pokedex-monorepo/').replace(/\/?$/, '/');
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const at = (rest: string) => new RegExp(`${escape(BASE)}${rest}$`);
/** Explore: the router writes the base without its trailing slash. */
const AT_EXPLORE = new RegExp(`${escape(BASE.replace(/\/$/, ''))}/?$`);

/**
 * Every request must stay on the static origin and succeed; only a deep
 * link's document may be a 404 (Pages answers it with 404.html, the app).
 */
const test = base.extend<{ network: { failed: string[]; foreign: string[] } }>({
  network: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL as string).origin;
      const failed: string[] = [];
      const foreign: string[] = [];
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('data:') || new URL(url).origin === origin) return route.continue();
        foreign.push(url);
        return route.abort('blockedbyclient');
      });
      page.on('response', (res) => {
        if (res.status() >= 400 && res.request().resourceType() !== 'document')
          failed.push(`${res.status()} ${res.url()}`);
      });
      page.on('requestfailed', (req) => {
        const reason = req.failure()?.errorText ?? '';
        // A navigation cancels the previous page's lazy images: aborted, not failed.
        if (!reason.includes('ERR_ABORTED') && !req.url().endsWith('/service-worker.js'))
          failed.push(`${reason} ${req.url()}`);
      });
      await use({ failed, foreign });
      expect(foreign, 'requests to another host').toEqual([]);
      expect(failed, 'failed requests').toEqual([]);
    },
    { auto: true }
  ]
});

const tour = (page: Page) => page.getByRole('alertdialog');

/** Waits until the popup has faded in and stopped moving. */
const tourSettled = async (page: Page) => {
  await expect(tour(page)).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const floater = document.querySelector('.react-joyride__floater');
        return floater ? getComputedStyle(floater).opacity : '0';
      })
    )
    .toBe('1');
};

const axe = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
  });
};

const STEPS = [
  'Welcome to the Pokédex demo',
  'Smart search (⌘K or Ctrl+K)',
  'Explore',
  'Creature cards and your Collection',
  'Compare',
  'Language and theme',
  'That is the tour'
];

test('a first visit takes the tour with the keyboard, then the whole demo works from static files', async ({
  page
}) => {
  await page.goto('');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);

  // The note says what this is, every page.
  const note = page.getByRole('complementary', { name: 'About this demo' });
  await expect(note).toContainText('Static demo');
  await expect(note.getByRole('link', { name: /README/ })).toHaveAttribute(
    'href',
    'https://github.com/YeCatherine/pokedex-monorepo#readme'
  );

  // The tour opens by itself on the first visit; focus moves into each popup; Enter goes on.
  for (const [i, title] of STEPS.entries()) {
    await expect(tour(page)).toHaveAccessibleName(title);
    await expect(tour(page)).toHaveAttribute('aria-modal', 'true');
    await expect(tour(page)).toContainText(`Step ${i + 1} of ${STEPS.length}`);
    const primary = tour(page).getByRole('button', { name: i === STEPS.length - 1 ? 'Done' : 'Next' });
    await expect(primary).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(tour(page)).toBeHidden();
  await expect(note.getByRole('button', { name: 'Take the tour' })).toBeFocused();
  expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toBe('done');

  // Once per browser.
  await page.reload();
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await page.waitForTimeout(500);
  await expect(tour(page)).toHaveCount(0);

  // A deep link on a first load: Pages answers 404.html, which boots the app on the right page.
  const detail = await page.goto('pokemon/fernlynx');
  expect(detail!.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fernlynx');
  // Its evolution chain (another static file) with every stage's artwork.
  await expect(page.getByRole('heading', { name: 'Evolution' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Evolution' }).getByRole('link', { name: 'thornlynx' })).toBeVisible();

  // Find, in Smart search.
  await page.getByRole('banner').getByRole('button', { name: 'Smart search' }).click();
  const search = page.getByRole('dialog', { name: 'Smart search' });
  await search.getByRole('combobox', { name: 'Search the Pokédex' }).fill('spark');
  const species = search.getByRole('listbox', { name: 'Results' }).getByRole('group', { name: 'Species' });
  await expect(species.getByRole('option').first()).toContainText('sparkit');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(at('pokemon/sparkit'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sparkit');

  // Describe, by looks, on this device.
  await page.goto('describe');
  const describe = page.getByRole('dialog', { name: 'Smart search' });
  await describe.getByRole('searchbox', { name: 'What does it look like?' }).fill('golden fox with zigzag stripes');
  await describe.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(describe.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText('sparkit');
  await page.keyboard.press('Escape');

  // Capture from Explore; it survives a reload and shows in the Collection.
  await page.goto('');
  const capture = page.locator('main .pokemon-grid').getByRole('button', { name: 'Capture ripplet' });
  await capture.click();
  await expect(capture).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(capture).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('banner').getByRole('link', { name: 'Collection' }).click();
  await expect(page.locator('main .pokemon-grid .pokemon-name')).toHaveText(['ripplet']);
  await page.reload();
  await expect(page.locator('main .pokemon-grid .pokemon-name')).toHaveText(['ripplet']);

  // The ⋮ menu: theme, then language.
  await page.getByRole('button', { name: 'More options' }).click();
  const themes = page.getByRole('radiogroup', { name: 'Theme' });
  await themes.getByRole('radio', { name: 'Light' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-forma-theme', 'light');
  await themes.getByRole('radio', { name: 'Dark' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-forma-theme', 'dark');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('link', { name: 'Ripplet (de)' })).toBeVisible();
  // The demo's note and tour stay English, marked so.
  await expect(note).toHaveAttribute('lang', 'en');
});

test('?tour=1 forces the tour, drops the parameter, and Escape skips it', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'done'), TOUR_KEY);
  await page.goto('collection?tour=1');
  await tourSettled(page);
  await expect(tour(page)).toHaveAccessibleName(STEPS[0]);
  // The steps point at Explore, so the tour runs there; a reload does not start it again.
  await expect(page).toHaveURL(AT_EXPLORE);
  await page.keyboard.press('Enter');
  await expect(tour(page)).toHaveAccessibleName(STEPS[1]);
  await page.keyboard.press('Escape');
  await expect(tour(page)).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), TOUR_KEY)).toBe('done');
});

test('"Take the tour" restarts it from any page; Back and Skip tour work', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'done'), TOUR_KEY);
  await page.goto('compare?names=fernlynx,cloudseal');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await tourSettled(page);
  await expect(page).toHaveURL(AT_EXPLORE);
  await tour(page).getByRole('button', { name: 'Next' }).click();
  await expect(tour(page)).toHaveAccessibleName(STEPS[1]);
  await tour(page).getByRole('button', { name: 'Back' }).click();
  await expect(tour(page)).toHaveAccessibleName(STEPS[0]);
  await tour(page).getByRole('button', { name: 'Skip tour' }).click();
  await expect(tour(page)).toBeHidden();
});

for (const theme of ['dark', 'light']) {
  test(`the page with the tour popup open has no WCAG 2.2 A/AA violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('pokedex-theme', mode), theme);
    await page.goto('');
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
    await tourSettled(page);
    expect(await axe(page)).toEqual([]);

    // A step that points at the page: the spotlight and the popup beside the Smart search button.
    await page.keyboard.press('Enter');
    await expect(tour(page)).toHaveAccessibleName(STEPS[1]);
    await tourSettled(page);
    expect(await axe(page)).toEqual([]);
    if (process.env.PAGES_DEMO_SCREENSHOT && theme === 'dark') await page.screenshot({ path: SCREENSHOT });
  });
}
