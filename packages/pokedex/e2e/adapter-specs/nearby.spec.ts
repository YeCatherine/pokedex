import path from 'path';
import { expect, test } from '../fixtures/adapter-test';
import { ADAPTER_ORIGIN } from '../fixtures/adapter-test';

/**
 * Drops nearby, end to end: browser -> pokedex-api (GraphQL) -> drops-rs
 * (Rust, clock pinned). The page starts at its default place; location then
 * comes from Playwright's mocked geolocation or is typed; the catch is done with the keyboard and lands in the
 * collection; the page is WCAG 2.2 A/AA clean.
 */
const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');
const HOME = { latitude: 52.52, longitude: 13.405 };

/** The nearest drop to HOME, read through the API like the page does. */
const nearestDrop = async (request: import('@playwright/test').APIRequestContext) => {
  const res = await request.post(`${ADAPTER_ORIGIN}/graphql`, {
    data: {
      query: 'query($lat: Float!, $lng: Float!) { dropsNearby(lat: $lat, lng: $lng) { drops { species lat lng } } }',
      variables: { lat: HOME.latitude, lng: HOME.longitude }
    }
  });
  return (await res.json()).data.dropsNearby.drops[0] as { species: string; lat: number; lng: number };
};

test('walk up to a drop and catch it with the keyboard', async ({ page, context, request }) => {
  const drop = await nearestDrop(request);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(HOME);
  await page.goto('nearby');
  await expect(page.getByRole('heading', { level: 1, name: 'Drops nearby' })).toBeVisible();

  await page.getByRole('button', { name: 'Use my location' }).focus();
  await page.keyboard.press('Enter');
  const list = page.getByRole('list', { name: 'Creatures nearby' });
  await expect(list.getByRole('listitem').first()).toContainText(drop.species);
  await expect(list.getByRole('listitem').first()).toContainText(/\d+ m (north|south|east|west)/);
  await expect(list.getByRole('listitem').first()).toContainText('15 min left');

  // Walk to it.
  await context.setGeolocation({ latitude: drop.lat, longitude: drop.lng });
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/graphql')),
    page.getByRole('button', { name: 'Use my location' }).click()
  ]);
  const catchButton = list.getByRole('button', { name: `Catch ${drop.species}` });
  await catchButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ask-status').filter({ hasText: 'Caught' })).toHaveText(
    `Caught ${drop.species}! It is in your collection.`
  );

  // The server refuses a second catch of the same drop by this device.
  await catchButton.click();
  await expect(page.locator('.ask-status').filter({ hasText: 'already' })).toHaveText('You already caught this one.');

  await page.goto('collection');
  await expect(page.getByRole('link', { name: new RegExp(drop.species, 'i') }).first()).toBeVisible();
});

test('a typed location works without sharing one, and the page is accessible', async ({ page }) => {
  // The map flies to each new list over 0.6 s, frame by frame (not a Web
  // Animation, so nothing to await), and axe measured whichever frame it
  // caught: mid-flight the markers sit stacked on one point. With reduced
  // motion the map jumps straight to its final view, so axe measures the
  // settled page every time.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('nearby');
  // The page starts at its default place; coordinates are a disclosure for power users.
  await expect(page.getByText(/Showing drops around .+ — use your location or search a place/)).toBeVisible();
  await page.getByText('Enter coordinates').click();
  await page.getByLabel('Latitude').fill('52.52');
  await page.getByLabel('Longitude').fill('13.405');
  await page.getByRole('button', { name: 'Show drops here' }).click();
  await expect(page.getByText('Around the typed location')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Creatures nearby' }).getByRole('listitem').first()).toBeVisible();

  await page.getByLabel('Latitude').fill('123');
  await page.getByRole('button', { name: 'Show drops here' }).click();
  await expect(page.getByRole('form', { name: 'Type a location' })).toContainText(
    'Latitude must be between -90 and 90'
  );

  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    type AxeNode = { target: string[]; failureSummary: string };
    const axe = (
      window as unknown as {
        axe: { run: (n: Document, o: object) => Promise<{ violations: { id: string; nodes: AxeNode[] }[] }> };
      }
    ).axe;
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }
    });
    // Name the nodes, so a failure says which control and why.
    return r.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary.replace(/\s+/g, ' ')}`)
    }));
  });
  expect(violations).toEqual([]);
});
