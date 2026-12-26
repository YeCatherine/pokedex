import { expect, test } from '@playwright/test';
import { caption, hold, still } from './caption';

/**
 * The product tour recorded into docs/demo (video -> GIF by
 * scripts/demo-gif.mjs), on real Pokémon: every step runs against the stack
 * `pnpm start` serves, and the expectations double as a smoke test: a tour
 * that shows a broken page fails instead of recording it.
 */
const API = process.env.DEMO_API ?? 'http://127.0.0.1:5204';
const STEPS = 8;
const HOME = { latitude: 52.52, longitude: 13.405 };

test('product tour', async ({ page, context, request }) => {
  // 1. Explore
  await page.goto('');
  await caption(
    page,
    1,
    STEPS,
    'Explore',
    'All 1,025 Pokémon from PokéAPI: React + TypeScript, the Forma design system, installable as a PWA and offline-ready.'
  );
  await hold(page, 1500);
  await page.getByRole('searchbox', { name: 'Search species' }).pressSequentially('pika', { delay: 140 });
  await expect(page.getByRole('link', { name: /pikachu/i }).first()).toBeVisible();
  await still(page, '01-explore');
  await hold(page);

  // 2. Ask: smart search
  await page.goto('ask');
  await caption(
    page,
    2,
    STEPS,
    'Ask: smart search',
    'The Python service turns the question into a typed filter ("lightning" = electric type), ranks with words + vectors, and answers only from what it found.'
  );
  const question = page.getByRole('searchbox', { name: 'Question' });
  await question.pressSequentially('lightning mouse-like creature', { delay: 70 });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link', { name: /pikachu/i })).toBeVisible();
  await caption(
    page,
    2,
    STEPS,
    'Ask: smart search',
    'The Python service turns the question into a typed filter ("lightning" = electric type), ranks with words + vectors, and answers only from what it found.'
  );
  await still(page, '02-ask');
  await hold(page, 3500);

  // 3. Describe it: on-device visual search
  await page.goto('describe?q=lightning%20mouse-like%20creature');
  await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText(/pikachu/i);
  await caption(
    page,
    3,
    STEPS,
    'Describe it',
    'Search by looks in the browser: colour, shape, genus and type, synonyms and typos, every match explained. An optional 23 MB model adds meaning.'
  );
  await still(page, '03-describe');
  await hold(page, 3200);

  // 4. Detail and capture
  await page.goto('pokemon/pikachu');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/pikachu/i);
  await caption(
    page,
    4,
    STEPS,
    'Detail',
    'Stats, evolution and artwork; Capture adds it to one collection shared by every open tab.'
  );
  await hold(page, 1500);
  await page
    .locator('.detail-hero')
    .getByRole('button', { name: /capture pikachu/i })
    .click();
  await still(page, '04-detail');
  await hold(page);

  // 5. Compare
  await page.goto('compare?names=pichu,pikachu,raichu');
  await expect(page.getByRole('table', { name: /^Comparing/ })).toBeVisible();
  await caption(
    page,
    5,
    STEPS,
    'Compare',
    'Up to three species side by side. The same feature also ships as a separately deployed micro-frontend with a built-in fallback.'
  );
  await still(page, '05-compare');
  await hold(page);

  // 6. Drops nearby: the Rust service
  const res = await request.post(`${API}/graphql`, {
    data: {
      query: 'query($lat: Float!, $lng: Float!) { dropsNearby(lat: $lat, lng: $lng) { drops { species lat lng } } }',
      variables: { lat: HOME.latitude, lng: HOME.longitude }
    }
  });
  const drop = (await res.json()).data.dropsNearby.drops[0] as { species: string; lat: number; lng: number };
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(HOME);
  await page.goto('nearby');
  await caption(
    page,
    6,
    STEPS,
    'Drops nearby',
    'A Rust service spawns creatures per map cell and 15-minute window; catches are checked on the server, and exact locations are never stored.'
  );
  await page.getByRole('button', { name: 'Use my location' }).click();
  const list = page.getByRole('list', { name: 'Creatures nearby' });
  await expect(list.getByRole('listitem').first()).toContainText(drop.species);
  await still(page, '06-nearby');
  await hold(page);
  await context.setGeolocation({ latitude: drop.lat, longitude: drop.lng });
  await page.getByRole('button', { name: 'Use my location' }).click();
  await list.getByRole('button', { name: `Catch ${drop.species}` }).click();
  await expect(page.getByText(`Caught ${drop.species}! It is in your collection.`)).toBeVisible();
  await hold(page, 2000);

  // 7. Collection
  await page.goto('collection');
  await expect(page.getByText(/2 species/)).toBeVisible();
  await caption(page, 7, STEPS, 'Collection', 'Everything caught on any page, kept on the device, works offline.');
  await still(page, '07-collection');
  await hold(page);

  // 8. Light theme
  await page.goto('');
  await page.getByRole('banner').getByRole('button', { name: 'More options' }).click();
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Light' }).check();
  await page.keyboard.press('Escape');
  await caption(
    page,
    8,
    STEPS,
    'Light theme',
    'Dark and light themes both come from Forma design tokens and pass WCAG 2.2 AA checks.'
  );
  await still(page, '08-light');
  await hold(page, 3000);
});
