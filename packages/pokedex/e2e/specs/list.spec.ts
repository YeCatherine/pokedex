import { expect, test } from '../fixtures/test';

const cardNames = (page) => page.locator('main .pokemon-card .pokemon-name > span');

test.describe('creature list', () => {
  test('renders every fixture creature in id order', async ({ page }) => {
    await page.goto('./');
    const names = cardNames(page);
    await expect(names).toHaveCount(30);
    await expect(names.first()).toHaveText('fernlynx(#1)');
    await expect(names.nth(10)).toHaveText('embermoth(#14)');
    await expect(names.last()).toHaveText('aurorafly(#90)');
  });

  test('filters by search text', async ({ page }) => {
    await page.goto('./');
    await expect(cardNames(page)).toHaveCount(30);
    await page.getByPlaceholder('Pokemon name').fill('LYNX');
    await expect(cardNames(page)).toHaveText(['fernlynx(#1)', 'thornlynx(#2)', 'grovelynx(#3)']);
    await page.getByPlaceholder('Pokemon name').fill('no-such-creature');
    await expect(cardNames(page)).toHaveCount(0);
  });

  test('sorts by name and by id', async ({ page }) => {
    await page.goto('./');
    const sort = page.locator('main select');
    await sort.selectOption('SortNameAZ');
    await expect(cardNames(page).first()).toHaveText('aurorafly(#90)');
    await sort.selectOption('SortNameZA');
    await expect(cardNames(page).first()).toHaveText('voltbug(#77)');
    await sort.selectOption('SortIDDesc');
    await expect(cardNames(page).first()).toHaveText('aurorafly(#90)');
  });

  test('suggestion is deterministic with a seed', async ({ browser, baseURL }) => {
    const suggestion = async () => {
      const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
      const page = await context.newPage();
      await page.route(/^(?!http:\/\/127\.0\.0\.1)/, (route) => route.abort());
      await page.goto('./');
      const name = page.locator('aside, .col-md-2').locator('.pokemon-name > span').first();
      await expect(name).not.toHaveText('');
      const text = await name.textContent();
      await context.close();
      return text;
    };
    expect(await suggestion()).toBe(await suggestion());
  });

  test('card image opens the detail page', async ({ page }) => {
    await page.goto('./');
    await page.locator('main .pokemon-card').filter({ hasText: 'cloudseal' }).getByRole('link').click();
    await expect(page).toHaveURL(/\/pokedex\/pokemon\/cloudseal$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My name is "Cloudseal"');
  });

  test('artwork is served locally', async ({ page }) => {
    await page.goto('./');
    const img = page.locator('main .pokemon-card img.pokemon-main-image').first();
    await expect(img).toHaveAttribute('src', '/sprites/pokemon/other/official-artwork/1.png');
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  });
});
