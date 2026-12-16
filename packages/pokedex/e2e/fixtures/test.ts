import { expect, test as base } from '@playwright/test';

export interface GuardOptions {
  /** Origins the page may use besides the fixture server's (e.g. a Compare remote). */
  extraOrigins: string[];
}

/**
 * `test` with an automatic network guard: any request to an origin other
 * than the fixture server (and `extraOrigins`) is aborted and fails the
 * test, so specs prove the app works fully offline.
 */
export const test = base.extend<{ networkGuard: string[] } & GuardOptions>({
  extraOrigins: [[], { option: true }],
  networkGuard: [
    async ({ page, baseURL, extraOrigins }, use) => {
      const allowed = [new URL(baseURL as string).origin, ...extraOrigins];
      const blocked: string[] = [];
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('data:') || allowed.includes(new URL(url).origin)) {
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
