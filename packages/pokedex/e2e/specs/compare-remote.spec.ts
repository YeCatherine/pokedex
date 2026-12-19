import { expect, test } from '../fixtures/test';
import type { APIRequestContext, Page } from '@playwright/test';

/**
 * Compare as a separately deployed Module Federation remote (run with
 * playwright.remote.config.ts): what the host does when the remote is
 * down, slow or failing, how it recovers, and that the rest of the app
 * keeps working meanwhile.
 */
const REMOTE_ORIGIN = `http://127.0.0.1:${process.env.E2E_REMOTE_PORT || 5205}`;

type Mode = 'up' | 'down' | 'error' | 'slow';
const setRemote = async (request: APIRequestContext, mode: Mode, delayMs = 0) => {
  const res = await request.post(`${REMOTE_ORIGIN}/__remote/mode`, { data: { mode, delayMs } });
  expect(res.ok()).toBe(true);
};
const remoteRequests = async (request: APIRequestContext): Promise<string[]> =>
  (await request.get(`${REMOTE_ORIGIN}/__remote/requests`)).json();

const table = (page: Page) => page.getByRole('table', { name: /^Comparing/ });
const failure = (page: Page) => page.locator('.compare-page .load-error');

test.describe('Compare from a remote', () => {
  test.afterEach(async ({ request }) => setRemote(request, 'up'));

  test('is fetched from the remote origin only when opened, and uses the host React', async ({ page, request }) => {
    await setRemote(request, 'up');
    const fromRemote: string[] = [];
    page.on('request', (r) => {
      if (r.url().startsWith(REMOTE_ORIGIN)) fromRemote.push(new URL(r.url()).pathname);
    });
    // Scripts the remote served that carry their own copy of Forma's components.
    const formaCopies: Promise<string | null>[] = [];
    page.on('response', (r) => {
      if (r.url().startsWith(REMOTE_ORIGIN) && r.url().endsWith('.js')) {
        formaCopies.push(
          r.text().then(
            (body) => (body.includes('forma-chip-remove') ? new URL(r.url()).pathname : null),
            () => null
          )
        );
      }
    });
    await page.goto('');
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
    expect(fromRemote).toEqual([]);

    await page.getByRole('link', { name: 'Compare' }).first().click();
    await expect(page.getByRole('heading', { name: 'Pick species to compare' })).toBeVisible();
    expect(fromRemote).toContain('/remoteEntry.js');
    // React is shared as a singleton: the remote's own React and ReactDOM copies are never fetched.
    expect(fromRemote.filter((path) => /prebuild__react(_mf_2_dom)?__prebuild/.test(path))).toEqual([]);
    // So is Forma: the remote renders the host's @forma/ui and never fetches a copy of it.
    expect((await Promise.all(formaCopies)).filter(Boolean)).toEqual([]);
    // The remote's component renders inside the host's router (links) and state (URL).
    await page.getByRole('combobox', { name: 'Add a species' }).fill('cloudseal');
    await page.getByRole('option', { name: 'cloudseal' }).click();
    await expect(page).toHaveURL(/compare\?names=cloudseal$/);
    await expect(page.getByRole('button', { name: 'Remove cloudseal from the comparison' })).toHaveClass(
      /\bforma-icon-button\b/
    );
    await table(page).getByRole('link', { name: 'cloudseal' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal');
  });

  test('when the remote is down: retried once, then explained; the catalog keeps working', async ({
    page,
    request
  }) => {
    await setRemote(request, 'down');
    await page.goto('compare?names=fernlynx,cloudseal');
    await expect(failure(page)).toHaveAttribute('data-error-kind', 'unavailable');
    await expect(page.getByRole('heading', { name: 'Compare is not available right now' })).toBeVisible();
    expect((await remoteRequests(request)).filter((path) => path === '/remoteEntry.js')).toHaveLength(2);
    await expect(page).toHaveURL(/compare\?names=fernlynx%2Ccloudseal$|compare\?names=fernlynx,cloudseal$/);

    // Everything else still works while Compare is out.
    await page.getByRole('link', { name: 'Explore' }).first().click();
    await expect(page.locator('main .pokemon-card')).toHaveCount(30);
    await page.locator('main .pokemon-card').filter({ hasText: 'cloudseal' }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal');
    await page.getByRole('link', { name: 'Collection' }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('recovers with Try again once the remote is back, keeping the selection', async ({ page, request }) => {
    await setRemote(request, 'down');
    await page.goto('compare?names=fernlynx,cloudseal');
    await expect(page.getByRole('heading', { name: 'Compare is not available right now' })).toBeVisible();

    await setRemote(request, 'up');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(table(page)).toHaveAccessibleName('Comparing fernlynx and cloudseal');
    await expect(table(page).locator('tfoot td')).toHaveText([/\d/, /\d/]);
  });

  test('a server error is reported as unavailable and recovers', async ({ page, request }) => {
    await setRemote(request, 'error');
    await page.goto('compare');
    await expect(failure(page)).toHaveAttribute('data-error-kind', 'unavailable');
    await setRemote(request, 'up');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Pick species to compare' })).toBeVisible();
  });

  test('a remote slower than the timeout is reported as such, and recovers', async ({ page, request }) => {
    // The e2e host build gives the remote 2 s per attempt.
    await setRemote(request, 'slow', 5000);
    await page.goto('compare?names=ripplet');
    await expect(failure(page)).toHaveAttribute('data-error-kind', 'timeout', { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Compare is taking too long' })).toBeVisible();
    await setRemote(request, 'up');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(table(page).locator('tfoot td')).toHaveText([/\d/]);
  });
});
