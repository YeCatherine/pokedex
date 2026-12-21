import { expect, test } from '../fixtures/test';

test.describe('creature detail', () => {
  test('shows stats, abilities, types, evolution chain and moves', async ({ page }) => {
    await page.goto('pokemon/fernlynx');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fernlynx');
    // A real table: caption, column headers and one row header per stat, plus the total.
    const stats = page.getByRole('table', { name: 'Base stats of Fernlynx' });
    await expect(stats.getByRole('columnheader')).toHaveText(['Stat', 'Value']);
    await expect(stats.locator('tbody th[scope="row"]')).toHaveText([
      'HP',
      'Attack',
      'Defense',
      'Special attack',
      'Special defense',
      'Speed'
    ]);
    await expect(stats.locator('tbody .stat__value')).toHaveText(['67', '84', '31', '48', '65', '82']);
    await expect(stats.locator('tfoot th[scope="row"]')).toHaveText('Total');
    await expect(stats.locator('tfoot td')).toHaveText('377');
    await expect(stats.locator('tbody .stat__bar')).toHaveCount(6);
    await expect(page.locator('.pokemon-abilities > *')).toHaveText(['canopy-cover', 'steady-footing']);
    await expect(page.locator('.pokemon-types > *')).toHaveText(['forest', 'earth']);
    // PokeAPI units: height 4 dm, weight 51 hg.
    await expect(page.locator('.pokemon-properties dd')).toHaveText(['0.4 m', '5.1 kg']);
    await expect(page.getByRole('heading', { name: 'Evolution' })).toBeVisible();
    await expect(page.locator('.evolution .pokemon-name')).toHaveText(['fernlynx', 'thornlynx', 'grovelynx']);
    await expect(page.getByRole('heading', { name: 'Moves (3)' })).toBeVisible();
    await expect(page.locator('.pokemon-moves a')).toHaveText(['leaf-pounce', 'quick-dash', 'stone-stomp']);
  });

  test('language switch changes the displayed name', async ({ page }) => {
    await page.goto('pokemon/crystalram');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crystalram');
    // The language lives in the toolbar's ⋮ More options.
    await page.getByRole('banner').getByRole('button', { name: 'More options' }).click();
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
