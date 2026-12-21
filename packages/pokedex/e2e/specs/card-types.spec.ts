import { expect, test } from '../fixtures/test';

const chips = (page, name: string) =>
  page
    .locator('main .pokemon-grid .pokemon-card')
    .filter({ has: page.getByRole('link', { name, exact: true }) })
    .locator('.type-chip');

test.describe('card types', () => {
  test('cards and the spotlight show their types', async ({ page }) => {
    await page.goto('./');
    await expect(chips(page, 'fernlynx')).toHaveText(['forest', 'earth']);
    // A known type reads its name from type.* (CSS shows it in capitals); fixture-only types stay as they came.
    await expect(chips(page, 'cloudseal')).toHaveText(['cloud', 'Water']);
    await expect(chips(page, 'cloudseal').nth(1)).toHaveAttribute('data-type', 'water');
    await expect(page.locator('.spotlight .type-chip').first()).toBeVisible();
  });

  test('a new search cancels the old request, and its late answer never renders', async ({ page }) => {
    // Record anything that ever shows the marker type inside the grid.
    await page.addInitScript(() => {
      (window as any).__staleSeen = false;
      new MutationObserver(() => {
        const grid = document.querySelector('main .pokemon-grid');
        if (grid && grid.textContent!.includes('stale-type')) (window as any).__staleSeen = true;
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    // While `slow` is set, Pokémon reads are held for 1.5 s and answered with
    // a marker type, standing in for an old, slow response.
    let slow = true;
    const aborted: string[] = [];
    page.on('requestfailed', (request) => {
      if (request.url().includes('/api/v2/pokemon/')) aborted.push(request.url());
    });
    await page.route('**/api/v2/pokemon/*', async (route) => {
      if (!slow) return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route
        .fulfill({ response, json: { ...body, types: [{ slot: 1, type: { name: 'stale-type', url: '' } }] } })
        .catch(() => {});
    });

    await page.goto('./');
    await expect(page.locator('main .pokemon-grid .pokemon-card')).toHaveCount(30);
    await page.waitForTimeout(400); // the grid's request (30 reads) is now in flight
    slow = false;
    await page.getByRole('searchbox', { name: 'Search species' }).fill('lynx');

    await expect(chips(page, 'fernlynx')).toHaveText(['forest', 'earth']);
    await expect(chips(page, 'grovelynx')).toHaveText(['forest', 'earth']);
    await page.waitForTimeout(2000); // past the held answers
    expect(aborted.length, 'the superseded reads were cancelled in the browser').toBeGreaterThanOrEqual(27);
    expect(await page.evaluate(() => (window as any).__staleSeen)).toBe(false);
    // (The spotlight's own request was never superseded, so it may show the held answer.)
    await expect(page.locator('main .pokemon-grid').getByText('stale-type')).toHaveCount(0);
  });
});
