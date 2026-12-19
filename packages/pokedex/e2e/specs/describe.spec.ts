import { expect, test } from '../fixtures/test';

test.describe('describe it', () => {
  test('finds a creature by its looks, from the nav, and explains the match', async ({ page }) => {
    await page.goto('');
    await page.getByRole('link', { name: 'Describe' }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Describe it');

    const box = page.getByRole('searchbox', { name: 'What does it look like?' });
    await expect(page.getByRole('link', { name: 'small yellow fox' })).toBeVisible();
    await box.fill('golden fox with zigzag stripes');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/describe\?q=golden\+fox\+with\+zigzag\+stripes$/);

    const first = page.getByRole('list', { name: 'Matches' }).getByRole('listitem').first();
    await expect(first.getByRole('link')).toHaveText('sparkit');
    // "golden" is read as PokeAPI's colour "yellow", and the result says so.
    await expect(first).toContainText('golden → yellow (colour)');
    await expect(first).toContainText('a small yellow creature with a four-legged body');
    await expect(page.locator('.ask-status')).toContainText(/matches? for “golden fox with zigzag stripes”/);
    await expect(page.getByText('Fuzzy match')).toBeVisible();

    await first.getByRole('link').click();
    await expect(page).toHaveURL(/pokemon\/sparkit$/);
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
