import { expect, test as base, APIRequestContext } from '@playwright/test';

/**
 * Ports for the fixture server and the adapter, from E2E_APP_PORT and
 * E2E_ADAPTER_PORT so runs can sit side by side. The adapter port is baked
 * into the build by `yarn e2e:adapter:build`, which reads the same variable;
 * playwright.adapter.config.ts refuses a build made for another port.
 */
const port = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535)
    throw new Error(`${name} must be a port number, got "${raw}"`);
  return value;
};
export const APP_PORT = port('E2E_APP_PORT', 5203);
export const ADAPTER_PORT = port('E2E_ADAPTER_PORT', 5204);
export const SEARCH_PORT = port('E2E_SEARCH_PORT', 5212);
export const SEARCH_ORIGIN = `http://127.0.0.1:${SEARCH_PORT}`;
export const DROPS_PORT = port('E2E_DROPS_PORT', 5222);
export const DROPS_ORIGIN = `http://127.0.0.1:${DROPS_PORT}`;
export const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
export const ADAPTER_ORIGIN = `http://127.0.0.1:${ADAPTER_PORT}`;

export interface Traffic {
  /** `METHOD /path` of every browser request to the adapter. */
  adapter: string[];
}

/**
 * `test` whose browser may talk to exactly two origins, the app and the
 * adapter. Anything else is aborted and fails the test, and so does any
 * browser request for upstream data on the app origin (/api/v2/), which
 * would mean the page bypassed the adapter.
 */
export const test = base.extend<{ traffic: Traffic }>({
  traffic: [
    async ({ page }, use) => {
      const traffic: Traffic = { adapter: [] };
      const blocked: string[] = [];
      const bypassed: string[] = [];
      await page.route('**/*', (route) => {
        const raw = route.request().url();
        if (raw.startsWith('data:')) return route.continue();
        const url = new URL(raw);
        if (url.origin === ADAPTER_ORIGIN) {
          traffic.adapter.push(`${route.request().method()} ${url.pathname}`);
          return route.continue();
        }
        if (url.origin === APP_ORIGIN) {
          if (url.pathname.startsWith('/api/')) bypassed.push(raw);
          return route.continue();
        }
        blocked.push(raw);
        return route.abort('blockedbyclient');
      });
      await use(traffic);
      expect(blocked, 'requests to origins other than the app and the adapter').toEqual([]);
      expect(bypassed, 'data requests that bypassed the adapter').toEqual([]);
    },
    { auto: true }
  ]
});

/** Makes the upstream answer `status` for one API path until faults are cleared. */
export const injectFault = async (request: APIRequestContext, path: string, status: number) => {
  const res = await request.post(`${APP_ORIGIN}/__fixtures/faults`, { data: { path, status } });
  expect(res.status()).toBe(204);
};

export const clearFaults = async (request: APIRequestContext) => {
  const res = await request.delete(`${APP_ORIGIN}/__fixtures/faults`);
  expect(res.status()).toBe(204);
};

export { expect };
