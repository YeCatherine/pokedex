import { expect, test } from '../fixtures/test';

const cardNames = (page) => page.locator('main .pokemon-grid .pokemon-name');
const cardIds = (page) => page.locator('main .pokemon-grid .pokemon-id');
const search = (page) => page.getByRole('searchbox', { name: 'Search species' });

test.describe('creature list', () => {
  test('renders every fixture creature in id order', async ({ page }) => {
    await page.goto('./');
    const names = cardNames(page);
    await expect(names).toHaveCount(30);
    await expect(names.first()).toHaveText('fernlynx');
    await expect(names.nth(10)).toHaveText('embermoth');
    await expect(names.last()).toHaveText('aurorafly');
    await expect(cardIds(page).first()).toHaveText('#001');
    await expect(cardIds(page).nth(10)).toHaveText('#014');
    await expect(cardIds(page).last()).toHaveText('#090');
  });

  test('filters by search text', async ({ page }) => {
    await page.goto('./');
    await expect(cardNames(page)).toHaveCount(30);
    await search(page).fill('LYNX');
    await expect(cardNames(page)).toHaveText(['fernlynx', 'thornlynx', 'grovelynx']);
    await search(page).fill('no-such-creature');
    await expect(cardNames(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'No species match "no-such-creature"' })).toBeVisible();
  });

  test('sorts by name and by id', async ({ page }) => {
    await page.goto('./');
    const sort = page.getByLabel('Sort');
    await sort.selectOption('name');
    await expect(cardNames(page).first()).toHaveText('aurorafly');
    await sort.selectOption('name-desc');
    await expect(cardNames(page).first()).toHaveText('voltbug');
    await sort.selectOption('number-desc');
    await expect(cardNames(page).first()).toHaveText('aurorafly');
    await expect(cardIds(page).first()).toHaveText('#090');
  });

  test('suggestion is deterministic with a seed', async ({ browser, baseURL }) => {
    const suggestion = async () => {
      const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
      const page = await context.newPage();
      await page.route(/^(?!http:\/\/127\.0\.0\.1)/, (route) => route.abort());
      await page.goto('./');
      const name = page.locator('.spotlight .spotlight__name');
      await expect(name).not.toHaveText('');
      const text = await name.textContent();
      await context.close();
      return text;
    };
    expect(await suggestion()).toBe(await suggestion());
  });

  test('a click anywhere on a card opens the detail page', async ({ page }) => {
    await page.goto('./');
    await page
      .locator('main .pokemon-grid .pokemon-card')
      .filter({ hasText: 'cloudseal' })
      .click({ position: { x: 40, y: 80 } });
    await expect(page).toHaveURL(/\/pokedex\/pokemon\/cloudseal$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal');
  });

  test('artwork is served locally', async ({ page }) => {
    await page.goto('./');
    const img = page.locator('main .pokemon-grid img.pokemon-main-image').first();
    await expect(img).toHaveAttribute('src', '/sprites/pokemon/other/official-artwork/1.png');
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  });
});

test.describe('filters in the URL', () => {
  test('a shared link restores search and sort, and they survive a reload and a round trip', async ({ page }) => {
    await page.goto('./?q=lynx&sort=name-desc');
    await expect(cardNames(page)).toHaveText(['thornlynx', 'grovelynx', 'fernlynx']);
    await expect(search(page)).toHaveValue('lynx');
    await page.reload();
    await expect(cardNames(page)).toHaveText(['thornlynx', 'grovelynx', 'fernlynx']);
    await page
      .locator('main .pokemon-grid .pokemon-card')
      .filter({ hasText: 'grovelynx' })
      .click({ position: { x: 40, y: 80 } });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Grovelynx');
    await page.goBack();
    await expect(page).toHaveURL(/\?q=lynx&sort=name-desc$/);
    await expect(cardNames(page)).toHaveText(['thornlynx', 'grovelynx', 'fernlynx']);
  });

  test('typing does not add a history entry per keystroke', async ({ page }) => {
    await page.goto('./');
    await expect(cardNames(page)).toHaveCount(30);
    const before = await page.evaluate(() => history.length);
    await search(page).pressSequentially('lynx');
    await expect(page).toHaveURL(/\?q=lynx$/);
    expect(await page.evaluate(() => history.length)).toBe(before);
  });
});
