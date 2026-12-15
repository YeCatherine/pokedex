import { expect, test } from '../fixtures/test';

test.describe('creature detail', () => {
  test('shows stats, abilities, types, evolution chain and moves', async ({ page }) => {
    await page.goto('pokemon/fernlynx');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fernlynx');
    await expect(page.locator('.pokemon-base-stats .stat__name')).toHaveText([
      'hp',
      'attack',
      'defense',
      'special-attack',
      'special-defense',
      'speed'
    ]);
    await expect(page.locator('.pokemon-base-stats .stat__value')).toHaveText(['67', '84', '31', '48', '65', '82']);
    await expect(page.locator('.pokemon-abilities > *')).toHaveText(['canopy-cover', 'steady-footing']);
    await expect(page.locator('.pokemon-types > *')).toHaveText(['forest', 'earth']);
    // PokeAPI units: height 4 dm, weight 51 hg.
    await expect(page.locator('.pokemon-properties dd')).toHaveText(['0.4 m', '5.1 kg']);
    await expect(page.getByRole('heading', { name: 'Evolution chain' })).toBeVisible();
    await expect(page.locator('.evolution-chain .pokemon-name')).toHaveText([
      'fernlynx',
      'thornlynx',
      'grovelynx'
    ]);
    await expect(page.locator('.pokemon-moves a')).toHaveText(['leaf-pounce', 'stone-stomp', 'quick-dash']);
  });

  test('language switch changes the displayed name', async ({ page }) => {
    await page.goto('pokemon/crystalram');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crystalram');
    await page.locator('select[name="languages"]').selectOption('de');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crystalram (de)');
  });

  test('move link opens the move page', async ({ page }) => {
    await page.goto('pokemon/embermoth');
    // A pointer click: nothing fixed (header, footer, bottom navigation) may
    // cover the last row of moves.
    await page.getByRole('link', { name: 'ember-dust' }).click({ timeout: 5000 });
    await expect(page).toHaveURL(/\/pokedex\/move\/ember-dust$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('"ember-dust" move');
  });
});
