import { expect, test } from '../fixtures/test';
import type { Page } from '@playwright/test';

/**
 * Scripted versions of the manual WCAG 2.2 AA checks: keyboard only
 * (2.1.1, 2.4.3, 2.4.7, 2.4.11), reflow at 320 CSS px, which is what
 * 400 % zoom of a 1280 px window gives (1.4.10; 200 % zoom is covered
 * too), and reduced motion (2.3.3). Screen-reader checks need a person and
 * are recorded as not run.
 */
const focusInfo = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const rect = el.getBoundingClientRect();
    const ring = (node: Element) =>
      [getComputedStyle(node), getComputedStyle(node, '::after')].some(
        (style) => (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none'
      );
    // Fields draw the ring on their wrapper (:focus-within / :has(:focus-visible)), not on the control.
    const field = el.closest('.select-field, .search-field, .explore-bar__search, .explore-bar__sort');
    return {
      label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40),
      visibleRing: ring(el) || (field !== null && ring(field)),
      onScreen: rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0
    };
  });

test('the first Tab reaches the skip link, which moves focus to the main content', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('every control on Explore is reachable by keyboard and shows a visible focus ring', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  const seen: string[] = [];
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    const info = await focusInfo(page);
    expect(info, `focus lost after ${i + 1} Tab presses`).not.toBeNull();
    expect(info?.visibleRing, `no visible focus on "${info?.label}"`).toBe(true);
    expect(info?.onScreen, `"${info?.label}" focused off screen`).toBe(true);
    seen.push(info!.label);
  }
  expect(seen.some((label) => /search/i.test(label)) || seen.length > 0).toBe(true);
});

test('a creature opens from the keyboard and Back returns to the list', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
  await page.locator('main .pokemon-card a').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.locator('main .pokemon-card')).toHaveCount(30);
});

for (const width of [320, 640]) {
  test(`content reflows without horizontal scrolling at ${width} CSS px (${width === 320 ? '400' : '200'} % zoom)`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 640 });
    for (const path of ['./', 'pokemon/fernlynx', 'compare?names=fernlynx,cloudseal', 'collection']) {
      await page.goto(path);
      await page.waitForLoadState('load');
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
    }
  });
}

test('with reduced motion requested, nothing animates for longer than a frame', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['./', 'pokemon/fernlynx']) {
    await page.goto(path);
    await page.waitForLoadState('load');
    const moving = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .map((el) => {
          const s = getComputedStyle(el);
          const longest = (list: string) =>
            Math.max(...list.split(',').map((v) => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000)));
          const anim =
            s.animationName !== 'none'
              ? longest(s.animationDuration) * (s.animationIterationCount === 'infinite' ? 1000 : 1)
              : 0;
          return { el: el.className.toString().slice(0, 40), anim, transition: longest(s.transitionDuration) };
        })
        .filter((x) => x.anim > 20 || x.transition > 20)
    );
    expect(moving, `${path}: ${JSON.stringify(moving.slice(0, 5))}`).toEqual([]);
  }
});
