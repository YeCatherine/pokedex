import type { BrowserContext } from '@playwright/test';

/**
 * Takes a browser context offline for real. Playwright's setOffline makes
 * navigator.onLine false and fails the page's own requests, but a service
 * worker's fetches still reach the network. The fixture server drops every
 * connection that carries the fixture-offline cookie (see server.js), which
 * cuts the page, its workers and its service worker alike, for this
 * context only.
 */
export const goOffline = async (context: BrowserContext, origin: string): Promise<void> => {
  await context.addCookies([{ name: 'fixture-offline', value: '1', url: origin }]);
  await context.setOffline(true);
};

export const goOnline = async (context: BrowserContext): Promise<void> => {
  await context.clearCookies({ name: 'fixture-offline' });
  await context.setOffline(false);
};
