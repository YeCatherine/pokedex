import path from 'path';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures/test';
import { summary } from '../../src/features/ops/fixtures';
import { de } from '../../src/i18n/messages/de';
import { ja } from '../../src/i18n/messages/ja';
import type { Messages } from '../../src/i18n/translate';

/**
 * The UI switched to German, then Japanese, with the language menu: Explore,
 * Ops and Your data speak it and stay WCAG 2.2 A/AA clean.
 *
 * Ops and Your data exist only in builds with the API, so this runs on the
 * nearby build (GraphQL at /pokedex/__stub/). Its /ops/summary and
 * /catalogues answers are routes here; nothing leaves the fixture origin.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');
const CLIENT = 'AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB';

const axeViolations = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return result.violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target.join(' ')).join(', ')}`);
  });
};

/** Ops numbers with the streamed agent route in them. */
const OPS = summary();
OPS.api.requests.byRoute = { ...OPS.api.requests.byRoute, agent: 2 };
OPS.api.latencyMs.byRoute = { ...OPS.api.latencyMs.byRoute, agent: { count: 2, p50: 900, p95: 2100 } };

/** What pokedex-api answers to an upload of the sample shop. */
const UPLOADED = {
  id: 'c0123456789abcde',
  name: 'outdoor-gear',
  rows: 60,
  items: 60,
  skippedRows: 0,
  columns: ['sku', 'name', 'category', 'price_eur', 'description'],
  mapping: { id: 'sku', name: 'name', text: ['description'], numeric: ['price_eur'], categorical: ['category'] },
  inferred: true,
  errors: [],
  errorCount: 0,
  buildMs: 12,
  limits: { maxBytes: 2_000_000, maxRows: 5000, maxColumns: 40, maxCatalogues: 3 }
};

const stubApi = async (page: Page) => {
  // Explore's catalogue, from the fixture server's PokeAPI copy.
  await page.route('**/pokedex/__stub/graphql', async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    if (query.includes('CatalogPage')) {
      const list = await route.fetch({
        url: new URL('/api/v2/pokemon-species?limit=1200', route.request().url()).href
      });
      const { results } = (await list.json()) as { results: { name: string; url: string }[] };
      const edges = results.map(({ name, url }) => ({
        node: { id: Number(url.split('/').filter(Boolean).pop()), name }
      }));
      return route.fulfill({
        json: {
          data: { species: { totalCount: edges.length, edges, pageInfo: { hasNextPage: false, endCursor: null } } }
        }
      });
    }
    return route.fulfill({ json: { data: null, errors: [{ message: 'not stubbed' }] } });
  });
  await page.route('**/pokedex/__stub/ops/summary', (route) => route.fulfill({ json: OPS }));
  await page.route('**/pokedex/__stub/catalogues**', (route) =>
    route.fulfill({ json: UPLOADED, headers: { 'x-pokedex-client': CLIENT } })
  );
};

/** ⋮ More options -> the language select, named in the language shown now. */
const chooseLanguage = async (page: Page, menuName: string, selectName: string, value: string) => {
  await page.getByRole('button', { name: menuName }).click();
  await page.getByRole('combobox', { name: selectName }).selectOption(value);
  await expect(page.locator('html')).toHaveAttribute('lang', value);
  await page.keyboard.press('Escape');
};

const checkPages = async (page: Page, d: Messages) => {
  await page.goto('./');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await expect(page.getByRole('heading', { level: 1, name: d['explore.pageTitle'] })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.goto('ops');
  await expect(page.getByRole('heading', { level: 1, name: d['nav.ops'] })).toBeVisible();
  const routes = page.getByRole('table', { name: d['ops.routes'] });
  await expect(routes.getByRole('rowheader', { name: d['ops.label.agent'] })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await page.goto('data');
  await expect(page.getByRole('heading', { level: 1, name: d['nav.data'] })).toBeVisible();
  await page.getByRole('button', { name: d['catalogue.sample'] }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'outdoor-gear' })).toBeFocused();
  await expect(page.getByLabel(d['mapping.roleOf'].replace('{column}', 'price_eur'))).toHaveValue('numeric');
  expect(await axeViolations(page)).toEqual([]);
};

test('Explore, Ops and Your data in German and Japanese pass axe', async ({ page }) => {
  await stubApi(page);
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await chooseLanguage(page, 'More options', 'Language', 'de');
  await checkPages(page, de);

  await chooseLanguage(page, de['menu.button'], de['language.label'], 'ja');
  await checkPages(page, ja);

  // The upload's answer carried a client id; the page kept it for the next /catalogues request.
  expect(await page.evaluate(() => localStorage.getItem('pokedex-catalogue-client'))).toBe(
    'AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB'
  );
});
