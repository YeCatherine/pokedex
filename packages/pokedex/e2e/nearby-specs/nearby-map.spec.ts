import path from 'path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures/test';

/**
 * Drops nearby with the OpenStreetMap map, offline: GraphQL, tiles and
 * Nominatim are answered by routes on the fixture origin (see
 * playwright.nearby.config.ts) and the network guard fails anything else.
 * Keyboard only, axe WCAG 2.2 A/AA clean in both themes.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');
/** A 1x1 grey PNG: every tile. */
const TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN4+ODhfwAI3gO3Zbz1JQAAAABJRU5ErkJggg==',
  'base64'
);
const NOW = 1800000000;
const DEFAULT = { lat: 52.3791, lng: 4.9003 };
const DAM = { lat: 52.3731, lng: 4.8926 };
const HOME = { latitude: 52.52, longitude: 13.405 };

interface Stub {
  drops: 'ok' | 'down';
  dropsAt: { lat: number; lng: number }[];
  searches: string[];
}

/** Two drops around any asked point: one 120 m north, one 8 m east (in range). */
const dropsAround = ({ lat, lng }: { lat: number; lng: number }) => {
  const metresPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);
  return [
    {
      id: 'd1',
      speciesId: 8,
      species: 'tidewhisk',
      lat: lat + 120 / 111320,
      lng,
      expiresAt: NOW + 720,
      distanceM: 120,
      direction: 'north',
      inRange: false
    },
    {
      id: 'd2',
      speciesId: 3,
      species: 'cloudseal',
      lat,
      lng: lng + 8 / metresPerDegLng,
      expiresAt: NOW + 300,
      distanceM: 8,
      direction: 'east',
      inRange: true
    }
  ];
};

const stubServices = async (page: Page): Promise<Stub> => {
  const stub: Stub = { drops: 'ok', dropsAt: [], searches: [] };
  await page.route('**/pokedex/__stub/tiles/**', (route) => route.fulfill({ contentType: 'image/png', body: TILE }));
  await page.route('**/pokedex/__stub/nominatim/**', (route) => {
    stub.searches.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    return route.fulfill({
      json: [
        { place_id: 1, lat: String(DAM.lat), lon: String(DAM.lng), display_name: 'Dam, Amsterdam' },
        { place_id: 2, lat: '52.3676', lon: '4.9041', display_name: 'Amsterdam, Netherlands' }
      ]
    });
  });
  await page.route('**/pokedex/__stub/graphql', (route) => {
    const { query, variables } = route.request().postDataJSON() as {
      query: string;
      variables: { lat: number; lng: number };
    };
    if (query.includes('DropsNearby')) {
      if (stub.drops === 'down') return route.abort('connectionrefused');
      stub.dropsAt.push({ lat: variables.lat, lng: variables.lng });
      return route.fulfill({
        json: { data: { dropsNearby: { now: NOW, drops: dropsAround(variables), traceId: 't' } } }
      });
    }
    return route.fulfill({ json: { data: null, errors: [{ message: 'not stubbed' }] } });
  });
  return stub;
};

/** Counts calls to the Geolocation API, so the test can prove nothing was asked. */
const countGeolocation = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __geoAsks: number };
    w.__geoAsks = 0;
    const geo = navigator.geolocation;
    const get = geo.getCurrentPosition.bind(geo);
    const watch = geo.watchPosition.bind(geo);
    geo.getCurrentPosition = (...args) => {
      w.__geoAsks += 1;
      return get(...args);
    };
    geo.watchPosition = (...args) => {
      w.__geoAsks += 1;
      return watch(...args);
    };
  });

/** Presses Tab until `target` has focus: proves it is reachable by keyboard. */
const tabTo = async (page: Page, target: Locator, max = 80) => {
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
  }
  throw new Error('not reachable with Tab');
};

const axeViolations = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: { run: (n: Node, o: object) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> };
      }
    ).axe;
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
};

const list = (page: Page) => page.getByRole('list', { name: 'Creatures nearby' });

for (const theme of ['dark', 'light'] as const) {
  test(`starts at the default place without asking, shows the map, and is accessible (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => window.localStorage.setItem('pokedex-theme', mode), theme);
    await countGeolocation(page);
    const stub = await stubServices(page);
    await page.goto('nearby');

    await expect(page.locator('html')).toHaveAttribute('data-forma-theme', theme);
    await expect(
      page.getByText('Showing drops around Amsterdam Centraal — use your location or search a place.')
    ).toBeVisible();
    await expect(list(page).getByRole('listitem')).toHaveCount(2);
    expect(stub.dropsAt[0]).toEqual(DEFAULT);
    expect(await page.evaluate(() => (window as unknown as { __geoAsks: number }).__geoAsks)).toBe(0);

    // The map: tiles from the (stubbed) tile server, the required attribution, a marker per drop.
    const map = page.getByRole('region', { name: /Map of drops/ });
    await expect(map).toBeVisible();
    await expect(map.locator('.leaflet-tile-loaded').first()).toBeAttached();
    await expect(map.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
    // Over tiles axe cannot judge contrast, so the attribution must sit on an opaque themed surface.
    const attributionBg = await map
      .locator('.leaflet-control-attribution')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(attributionBg).toMatch(/^rgb\(/);
    await expect(map.getByRole('button', { name: 'tidewhisk, 120 m north, 12 min left' })).toBeVisible();
    await expect(map.getByRole('button', { name: 'cloudseal, 8 m east, 5 min left' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your location and privacy' })).toBeVisible();

    expect(await axeViolations(page)).toEqual([]);
  });
}

test('keyboard only: search a place, pick a marker, sync with the list, use the map centre', async ({ page }) => {
  const stub = await stubServices(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('nearby');
  await expect(list(page).getByRole('listitem')).toHaveCount(2);

  const box = page.getByRole('combobox', { name: 'Search for a place' });
  await tabTo(page, box);
  await page.keyboard.type('Dam');
  // Nominatim forbids search-as-you-type: nothing leaves until Enter.
  await page.waitForTimeout(1500);
  expect(stub.searches).toEqual([]);
  await page.keyboard.press('Enter');
  const options = page.getByRole('listbox', { name: 'Places' }).getByRole('option');
  await expect(options).toHaveCount(2);
  await page.keyboard.press('ArrowDown');
  await expect(box).toHaveAttribute('aria-activedescendant', (await options.first().getAttribute('id')) as string);
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('Dam, Amsterdam');
  await expect(page.getByText('Showing drops around Dam, Amsterdam.')).toBeVisible();
  await expect.poll(() => stub.dropsAt.at(-1)).toEqual(DAM);
  // Sent on Enter only: one request for the whole word, none for the place just chosen.
  expect(stub.searches).toEqual(['Dam']);
  await expect(list(page).getByRole('listitem')).toHaveCount(2);

  // A marker is a keyboard button; choosing it highlights its list item.
  const marker = page.getByRole('button', { name: 'tidewhisk, 120 m north, 12 min left' });
  await tabTo(page, marker);
  await page.keyboard.press('Enter');
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
  await expect(list(page).getByRole('listitem').first()).toHaveClass(/is-selected/);
  await expect(page.getByRole('button', { name: 'Show tidewhisk on map' })).toHaveAttribute('aria-pressed', 'true');

  // And the other way round.
  const show = page.getByRole('button', { name: 'Show cloudseal on map' });
  await tabTo(page, show);
  await page.keyboard.press('Space');
  await expect(show).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'cloudseal, 8 m east, 5 min left' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(marker).toHaveAttribute('aria-pressed', 'false');

  // The keyboard alternative to clicking the map.
  const calls = stub.dropsAt.length;
  await tabTo(page, page.getByRole('button', { name: 'Use map centre' }));
  await page.keyboard.press('Enter');
  await expect.poll(() => stub.dropsAt.length).toBe(calls + 1);
  await expect(page.getByText('Showing drops around the point you picked on the map.')).toBeVisible();

  // Escape closes the list of places; a second Escape clears the text.
  await box.focus();
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('');
});

test('Use my location with permission granted recentres and reloads drops there', async ({
  page,
  context,
  baseURL
}) => {
  await context.grantPermissions(['geolocation'], { origin: new URL(baseURL as string).origin });
  await context.setGeolocation(HOME);
  const stub = await stubServices(page);
  await page.goto('nearby');
  await expect(list(page).getByRole('listitem')).toHaveCount(2);

  await tabTo(page, page.getByRole('button', { name: 'Use my location' }));
  await page.keyboard.press('Enter');
  await expect(page.getByText('Showing drops around your location.')).toBeVisible();
  await expect.poll(() => stub.dropsAt.at(-1)).toEqual({ lat: HOME.latitude, lng: HOME.longitude });
  await expect(page.getByText('Asking the browser for your location…')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Using your location.' })).toBeVisible();
});

test('a refused location explains how to allow it; the default place keeps working', async ({ page }) => {
  await stubServices(page);
  await page.goto('nearby');
  await expect(list(page).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText(/Location is blocked for this site/)).toBeVisible();
  await expect(page.getByText('Asking the browser for your location…')).toHaveCount(0);
  await expect(list(page).getByRole('listitem')).toHaveCount(2);
});

test('drops service down: a compact error with Retry, while the map and search keep working', async ({ page }) => {
  const stub = await stubServices(page);
  stub.drops = 'down';
  await page.goto('nearby');
  const results = page.getByRole('region', { name: 'Drops', exact: true });
  const alert = results.getByRole('alert');
  await expect(alert).toContainText('The drops service can’t be reached right now');
  expect((await alert.boundingBox())?.height ?? 999).toBeLessThan(160);
  await expect(page.getByRole('region', { name: /Map of drops/ })).toBeVisible();

  await page.getByRole('combobox', { name: 'Search for a place' }).fill('Dam');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Places' }).getByRole('option')).toHaveCount(2);

  stub.drops = 'ok';
  await tabTo(page, alert.getByRole('button', { name: 'Retry' }));
  await page.keyboard.press('Enter');
  await expect(list(page).getByRole('listitem')).toHaveCount(2);
  await expect(results.getByRole('alert')).toHaveCount(0);
});
