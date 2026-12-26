import path from 'path';
import { Page } from '@playwright/test';

/** docs/demo at the repository root: the recorded tour and its stills. */
export const DEMO_DIR = path.resolve(__dirname, '../../../../docs/demo');

/**
 * A caption card pinned to the bottom of the page for the recording only.
 * It is aria-hidden and ignores the pointer, so the page under it behaves as
 * it does for a user; it is re-added after every navigation.
 */
export const caption = async (page: Page, step: number, total: number, title: string, text: string) => {
  await page.evaluate(
    ({ step, total, title, text }) => {
      document.getElementById('demo-caption')?.remove();
      const card = document.createElement('div');
      card.id = 'demo-caption';
      card.setAttribute('aria-hidden', 'true');
      card.style.cssText = [
        'position:fixed',
        'right:20px',
        'bottom:20px',

        'z-index:2147483647',
        'max-width:min(420px,calc(100vw - 40px))',
        'padding:14px 18px',
        'border-radius:14px',
        'background:rgba(17,24,39,.94)',
        'color:#fff',
        'font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif',
        'box-shadow:0 10px 30px rgba(0,0,0,.35)',
        'pointer-events:none'
      ].join(';');
      const head = document.createElement('div');
      head.style.cssText = 'font-weight:700;font-size:16px;margin-bottom:4px';
      head.textContent = step + '/' + total + '  ' + title;
      const body = document.createElement('div');
      body.style.cssText = 'opacity:.92';
      body.textContent = text;
      card.append(head, body);
      document.body.append(card);
    },
    { step, total, title, text }
  );
};

/** Hold a frame long enough to read in the recording. */
export const hold = (page: Page, ms = 2600) => page.waitForTimeout(ms);

/**
 * Wait until what is on screen has loaded: the network is quiet, every
 * visible image (artwork from PokéAPI) has decoded and, on the map, the
 * tiles are in. Best effort: a slow network gives up after `ms` rather than
 * failing the tour, and the still shows what loaded by then.
 */
export const settle = async (page: Page, ms = 20000) => {
  await page.waitForLoadState('networkidle', { timeout: ms }).catch(() => undefined);
  await page
    .waitForFunction(
      () => {
        const inView = (el: Element) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
        };
        const images = [...document.images].filter(inView);
        const tiles = document.querySelectorAll('.leaflet-tile-container');
        const tilesIn = !tiles.length || document.querySelectorAll('.leaflet-tile-loaded').length > 0;
        return tilesIn && images.every((img) => img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: ms, polling: 250 }
    )
    .catch(() => undefined);
};

export const still = async (page: Page, name: string) => {
  await settle(page);
  await page.screenshot({ path: path.join(DEMO_DIR, name + '.png'), animations: 'disabled' });
};
