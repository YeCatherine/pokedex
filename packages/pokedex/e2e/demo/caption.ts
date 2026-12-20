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

export const still = (page: Page, name: string) =>
  page.screenshot({ path: path.join(DEMO_DIR, name + '.png'), animations: 'disabled' });
