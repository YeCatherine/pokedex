import { expect, test } from '../fixtures/test';

test.describe('creature detail', () => {
  test('shows stats, abilities, types, evolution chain and moves', async ({ page }) => {
    await page.goto('pokemon/fernlynx');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My name is "Fernlynx"');
    await expect(page.locator('.pokemon-base-stats > *')).toHaveText([
      'hp - 67',
      'attack - 84',
      'defense - 31',
      'special-attack - 48',
      'special-defense - 65',
      'speed - 82'
    ]);
    await expect(page.locator('.pokemon-abilities > *')).toHaveText(['canopy-cover', 'steady-footing']);
    await expect(page.locator('.pokemon-types > *')).toHaveText(['forest', 'earth']);
    await expect(page.locator('.pokemon-properties > *')).toHaveText(['weight - 51', 'height - 4', 'order - 1']);
    await expect(page.getByRole('heading', { name: 'Evolution Chain' })).toBeVisible();
    await expect(page.locator('.list-group-horizontal.card .pokemon-name > span')).toHaveText([
      'fernlynx',
      'thornlynx',
      'grovelynx'
    ]);
    await expect(page.locator('.pokemon-moves h5')).toHaveText(['leaf-pounce', 'stone-stomp', 'quick-dash']);
  });

  test('language switch changes the displayed name', async ({ page }) => {
    await page.goto('pokemon/crystalram');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My name is "Crystalram"');
    await page.locator('select[name="languages"]').selectOption('de');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('My name is "Crystalram (de)"');
  });

  test('move link opens the move page', async ({ page }) => {
    await page.goto('pokemon/embermoth');
    // Keyboard activation: on desktop the fixed-bottom footer currently sits
    // over the last row of moves and intercepts pointer clicks (known layout
    // defect, tracked for the layout rework).
    await page.getByRole('link', { name: 'ember-dust' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/pokedex\/move\/ember-dust$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('"ember-dust" move');
  });
});
