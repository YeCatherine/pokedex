import { expect, test } from '../fixtures/test';

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (buffer: Buffer) => {
  expect(buffer.subarray(1, 4).toString('ascii')).toBe('PNG');
  return `${buffer.readUInt32BE(16)}x${buffer.readUInt32BE(20)}`;
};

test.describe('installable app', () => {
  test('the manifest describes the app under /pokedex/ with icons of the declared sizes', async ({
    page,
    request,
    baseURL
  }) => {
    await page.goto('');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifestUrl = new URL(href!, page.url()).href;
    const manifest = await (await request.get(manifestUrl)).json();
    const base = new URL(baseURL!).pathname; // /pokedex/
    expect(manifest).toMatchObject({ name: 'Pokédex', short_name: 'Pokédex', display: 'standalone' });
    expect(new URL(manifest.start_url, manifestUrl).pathname).toBe(base);
    expect(new URL(manifest.scope, manifestUrl).pathname).toBe(base);
    expect(new URL(manifest.id, manifestUrl).pathname).toBe(base);
    // The theme colour matches the page's, so the installed window frame does too.
    expect(manifest.theme_color.toLowerCase()).toBe(
      (await page.locator('meta[name="theme-color"]').getAttribute('content'))!.toLowerCase()
    );

    const sizes: string[] = [];
    for (const icon of manifest.icons) {
      const res = await request.get(new URL(icon.src, manifestUrl).href);
      expect(res.status(), icon.src).toBe(200);
      expect(res.headers()['content-type']).toBe('image/png');
      expect(pngSize(await res.body()), icon.src).toBe(icon.sizes);
      sizes.push(`${icon.sizes} ${icon.purpose ?? 'any'}`);
    }
    expect(sizes).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']));

    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    expect(pngSize(await (await request.get(new URL(touch!, page.url()).href)).body())).toBe('180x180');
  });

  test.describe('with the service worker enabled', () => {
    test.use({ serviceWorkers: 'allow' });

    test('Chromium finds nothing that blocks installing it', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'installability is a Chromium DevTools check');
      await page.goto('');
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15000 });
      const cdp = await page.context().newCDPSession(page);
      const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
      expect(installabilityErrors).toEqual([]);
    });
  });
});
