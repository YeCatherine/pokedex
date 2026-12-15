import { expect, test as base } from '@playwright/test';

/**
 * `test` with an automatic network guard: any request to an origin other
 * than the fixture server is aborted and fails the test, so specs prove the
 * app works fully offline.
 */
export const test = base.extend<{ networkGuard: string[] }>({
  networkGuard: [
    async ({ page, baseURL }, use) => {
      const allowed = new URL(baseURL as string).origin;
      const blocked: string[] = [];
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('data:') || new URL(url).origin === allowed) {
          return route.continue();
        }
        blocked.push(url);
        return route.abort('blockedbyclient');
      });
      await use(blocked);
      expect(blocked, 'requests left the fixture origin').toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };
