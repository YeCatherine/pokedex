import { clearFaults, expect, injectFault, test } from '../fixtures/adapter-test';

test.beforeEach(async ({ request }) => {
  await clearFaults(request);
});

test.afterAll(async ({ request }) => {
  await clearFaults(request);
});

test.describe('app through pokedex-api', () => {
  test('lists the catalog loaded with GraphQL', async ({ page, traffic }) => {
    await page.goto('');
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
    await expect(page.locator('main .pokemon-card').first()).toContainText('fernlynx');
    expect(traffic.adapter).toContain('POST /graphql');
    expect(traffic.adapter.filter((r) => r.startsWith('GET /api/v2/pokemon-species'))).toEqual([]);
  });

  test('loads the types of a page of cards with one GraphQL request', async ({ page, traffic }) => {
    const cardTypeRequests: string[][] = [];
    page.on('request', (request) => {
      const body = request.method() === 'POST' ? request.postDataJSON() : null;
      if (body?.query?.includes('query CardTypes')) cardTypeRequests.push(body.variables.names);
    });
    await page.goto('');
    const fernlynx = page
      .locator('main .pokemon-grid .pokemon-card')
      .filter({ has: page.getByRole('link', { name: 'fernlynx', exact: true }) });
    await expect(fernlynx.locator('.type-chip')).toHaveText(['forest', 'earth']);
    // One request for the 30 cards, one for the spotlight; no per-card REST reads.
    expect(cardTypeRequests.map((names) => names.length).sort((a, b) => a - b)).toEqual([1, 30]);
    expect(traffic.adapter.filter((r) => r.startsWith('GET /api/v2/pokemon/'))).toEqual([]);
  });

  test('opens a detail page from one GraphQL query', async ({ page, traffic }) => {
    await page.goto('pokemon/cloudseal');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal');
    await expect(page.locator('.pokemon-types')).toContainText(/water/i);
    await expect(page.locator('.pokemon-moves a').first()).toBeVisible();
    // Detail data came from GraphQL; only the evolution chain is still REST, through the adapter.
    expect(traffic.adapter.filter((r) => /GET \/api\/v2\/(pokemon|pokemon-species)\//.test(r))).toEqual([]);
    await expect.poll(() => traffic.adapter.some((r) => r.startsWith('GET /api/v2/evolution-chain/'))).toBe(true);
  });

  test('opens a move page through the adapter REST routes', async ({ page, traffic }) => {
    await page.goto('move/tide-slap');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('"tide-slap" move');
    expect(traffic.adapter).toContain('GET /api/v2/move/tide-slap');
  });

  test('says when a Pokémon does not exist', async ({ page }) => {
    await page.goto('pokemon/nobody');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No Pokémon called "nobody"');
  });
});

test.describe('error states', () => {
  test('renders the Pokémon with a warning when only its species read fails', async ({ page, request }) => {
    await injectFault(request, '/api/v2/pokemon-species/cloudseal', 503);
    await page.goto('pokemon/cloudseal');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('cloudseal');
    await expect(page.locator('.partial-warning')).toContainText('Species details could not be loaded');
    await expect(page.locator('.pokemon-types')).toContainText(/water/i);
  });

  test('explains an upstream outage on the detail page and recovers on retry', async ({ page, request }) => {
    await injectFault(request, '/api/v2/pokemon/cloudseal', 503);
    await page.goto('pokemon/cloudseal');
    const error = page.locator('.load-error');
    await expect(error.getByRole('heading', { level: 1 })).toHaveText('Couldn\'t load "cloudseal"');
    await expect(error).toHaveAttribute('data-error-kind', 'unavailable');
    await expect(error).toContainText('not responding right now');

    await clearFaults(request);
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal');
  });

  test('explains a catalog outage on the list and recovers on retry', async ({ page, request }) => {
    await injectFault(request, '/api/v2/pokemon-species', 503);
    await page.goto('');
    const error = page.locator('main .load-error');
    await expect(error.getByRole('heading', { level: 1 })).toHaveText("Couldn't load the Pokédex");
    await expect(page.locator('main .pokemon-card')).toHaveCount(0);

    await clearFaults(request);
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  });
});
