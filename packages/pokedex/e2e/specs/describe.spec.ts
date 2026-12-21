import { expect, test } from '../fixtures/test';

test.describe('describe it', () => {
  test('finds a creature by its looks, from Smart search, and explains the match', async ({ page }) => {
    await page.goto('');
    await page.getByRole('button', { name: 'Smart search' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Smart search' });
    await dialog.getByRole('tab', { name: 'Describe' }).click();
    await expect(dialog.getByRole('tab', { name: 'Describe' })).toHaveAttribute('aria-selected', 'true');

    const box = dialog.getByRole('searchbox', { name: 'What does it look like?' });
    await expect(dialog.getByRole('button', { name: 'small yellow fox' })).toBeVisible();
    await box.fill('golden fox with zigzag stripes');
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();

    const first = dialog.getByRole('list', { name: 'Matches' }).getByRole('listitem').first();
    await expect(first.getByRole('link')).toHaveText('sparkit');
    // "golden" is read as PokeAPI's colour "yellow", and the result says so.
    await expect(first).toContainText('golden → yellow (colour)');
    await expect(first).toContainText('a small yellow creature with a four-legged body');
    await expect(dialog.locator('.ask-status')).toContainText(/matches? for “golden fox with zigzag stripes”/);
    await expect(dialog.getByText('Fuzzy match')).toBeVisible();

    await first.getByRole('link').click();
    await expect(page).toHaveURL(/pokemon\/sparkit$/);
    await expect(dialog).toBeHidden();
  });

  test('the /describe deep link writes the question to the URL', async ({ page }) => {
    await page.goto('describe');
    const dialog = page.getByRole('dialog', { name: 'Smart search' });
    await expect(dialog.getByRole('tab', { name: 'Describe' })).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('searchbox', { name: 'What does it look like?' }).fill('golden fox with zigzag stripes');
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/describe\?q=golden\+fox\+with\+zigzag\+stripes$/);
    await expect(dialog.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText('sparkit');
  });

  test('tolerates typos and keeps the question in the URL', async ({ page }) => {
    await page.goto('describe?q=purpel%20owl');
    await expect(page.getByRole('list', { name: 'Matches' }).getByRole('link').first()).toHaveText('owlumen');
    await page.reload();
    await expect(page.getByRole('searchbox', { name: 'What does it look like?' })).toHaveValue('purpel owl');
  });

  test('says when nothing matches', async ({ page }) => {
    await page.goto('describe?q=zzzz');
    await expect(page.locator('.ask-status')).toHaveText('Nothing matches “zzzz”');
  });
});
