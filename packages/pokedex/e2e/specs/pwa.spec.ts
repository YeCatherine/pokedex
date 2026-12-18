import { expect, test } from '../fixtures/test';
import { goOffline, goOnline } from '../fixtures/offline';

const TYPES: Array<[RegExp, RegExp]> = [
  [/\.m?js$/, /javascript/],
  [/\.css$/, /css/],
  [/\.html$/, /html/],
  [/\.json$/, /json/],
  [/\.(png|ico|svg)$/, /^image\//]
];

test.describe('production build assets and service worker', () => {
  test('serves every asset index.html and the precache manifest refer to', async ({ request }) => {
    const html = await (await request.get('')).text();
    const fromHtml = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    const sw = await request.get('service-worker.js');
    expect(sw.status()).toBe(200);
    const fromPrecache = [...(await sw.text()).matchAll(/["']?url["']?:\s*["']([^"']+)["']/g)].map((m) => m[1]);
    expect(fromHtml.length, 'assets referenced by index.html').toBeGreaterThan(3);
    expect(
      fromPrecache.filter((url) => /index\.html$/.test(url)),
      'app shell in the precache manifest'
    ).toHaveLength(1);

    const problems: string[] = [];
    for (const url of new Set([...fromHtml, ...fromPrecache])) {
      const res = await request.get(url);
      const type = res.headers()['content-type'] || '';
      const expected = TYPES.find(([ext]) => ext.test(new URL(url, 'http://x/').pathname));
      if (res.status() !== 200 || (expected && !expected[1].test(type)))
        problems.push(`${res.status()} ${type} ${url}`);
    }
    expect(problems).toEqual([]);
  });

  test.describe('with the service worker enabled', () => {
    test.use({ serviceWorkers: 'allow' });

    test('reloads a deep link offline from the precached app shell', async ({ page, context, baseURL }) => {
      await page.goto('');
      await expect(page.locator('main .pokemon-card')).toHaveCount(30);
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15000 });

      await goOffline(context, new URL(baseURL as string).origin);
      await page.goto('no/such/page');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page Not Found');
      await goOnline(context);
    });
  });
});
