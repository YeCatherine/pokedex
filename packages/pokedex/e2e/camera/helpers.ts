import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';

export const CACHE = path.resolve(process.env.VISION_CACHE || path.join(os.homedir(), '.cache', 'pokedex-vision'));

/** A cached PokeAPI sprite (downloaded by scripts/vision-cache.mjs), never a committed image. */
export const cachedSprite = (rel: string) => {
  const file = path.join(CACHE, 'sprites', `PokeAPI_sprites_master_sprites_pokemon_${rel.replace(/\//g, '_')}`);
  if (!fs.existsSync(file)) {
    throw new Error(`${file} is missing: run node scripts/vision-cache.mjs`);
  }
  return file;
};

/** `test` that fails when the page reaches any origin but the camera server. */
export const test = base.extend<{ networkGuard: string[] }>({
  networkGuard: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL as string).origin;
      const blocked: string[] = [];
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('data:') || url.startsWith('blob:') || new URL(url).origin === origin)
          return route.continue();
        blocked.push(url);
        return route.abort('blockedbyclient');
      });
      await use(blocked);
      expect(blocked, 'requests left the camera server').toEqual([]);
    },
    { auto: true }
  ]
});

const AXE = path.join(path.dirname(require.resolve('axe-core/package.json')), 'axe.min.js');

/** axe-core WCAG 2.2 A/AA violations on the page as it is now. */
export const axeViolations = async (page: Page) => {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    );

    const result = await (window as any).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
    });

    return result.violations.map((v: any) => ({
      id: v.id,
      impact: v.impact,

      nodes: v.nodes.map((n: any) => `${n.target.join(' ')}: ${n.failureSummary}`)
    }));
  });
};

/** Saves a full-page picture when CAMERA_EVIDENCE names a folder. */
export const screenshot = async (page: Page, name: string) => {
  const dir = process.env.CAMERA_EVIDENCE;
  if (dir) await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
};

export { expect };
