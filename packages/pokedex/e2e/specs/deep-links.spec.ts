import fs from 'fs';
import path from 'path';
import { expect, test } from '../fixtures/test';
import type { Page, Response } from '@playwright/test';

type Entry = { url: string; type: string; status: number; contentType: string };

const EXPECTED_CONTENT: Record<string, RegExp> = {
  script: /javascript/,
  stylesheet: /css/,
  image: /^image\//,
  font: /font|octet-stream/,
  manifest: /json/
};

/** Records every same-origin response the page makes while `run` executes. */
async function recordNetwork(page: Page, run: () => Promise<void>): Promise<Entry[]> {
  const entries: Entry[] = [];
  let last = Date.now();
  const onResponse = (res: Response) => {
    last = Date.now();
    entries.push({
      url: res.url(),
      type: res.request().resourceType(),
      status: res.status(),
      contentType: res.headers()['content-type'] || ''
    });
  };
  page.on('response', onResponse);
  await run();
  // Quiet period instead of 'networkidle' (which does not settle reliably with
  // the request guard's route handler installed).
  await expect.poll(() => Date.now() - last, { timeout: 15000 }).toBeGreaterThan(750);
  page.off('response', onResponse);
  return entries;
}

const ROUTES = [
  { name: 'list', path: '', check: (page: Page) => expect(page.locator('main .pokemon-card')).toHaveCount(30) },
  {
    name: 'detail',
    path: 'pokemon/cloudseal',
    check: (page: Page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('Cloudseal')
  },
  {
    name: 'move',
    path: 'move/tide-slap',
    check: (page: Page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('"tide-slap" move')
  },
  {
    name: 'collection',
    path: 'collection',
    check: (page: Page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing captured yet')
  },
  {
    name: 'unknown',
    path: 'no/such/page',
    check: (page: Page) => expect(page.getByRole('heading', { level: 1 })).toHaveText('Page Not Found')
  }
];

test.describe('production build deep links', () => {
  for (const route of ROUTES) {
    test(`${route.name} survives a direct load and a reload with every asset served correctly`, async ({
      page
    }, testInfo) => {
      const entries = await recordNetwork(page, async () => {
        await page.goto(route.path);
        await route.check(page);
        await page.reload();
        await route.check(page);
      });

      const log = path.join(testInfo.project.outputDir, 'network', `${testInfo.project.name}-${route.name}.json`);
      fs.mkdirSync(path.dirname(log), { recursive: true });
      fs.writeFileSync(log, JSON.stringify(entries, null, 1));

      const failed = entries.filter((e) => e.status >= 400);
      expect(failed, 'responses with an error status').toEqual([]);
      const wrongType = entries.filter(
        (e) => EXPECTED_CONTENT[e.type] && !EXPECTED_CONTENT[e.type].test(e.contentType)
      );
      expect(wrongType, 'assets served with the wrong content type (e.g. the SPA fallback)').toEqual([]);
      expect(entries.filter((e) => e.type === 'document').map((e) => e.status)).toEqual([200, 200]);
    });
  }
});
