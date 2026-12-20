import { defineConfig, devices } from '@playwright/test';

/**
 * Drops nearby with its map, fully offline.
 *
 * The page needs a GraphQL endpoint, so it has its own build
 * (`pnpm e2e:nearby:build` -> build-e2e-nearby) whose GraphQL, map tiles
 * and place search all point at /pokedex/__stub/ on the fixture origin.
 * The specs answer those with Playwright routes, and the network guard
 * (e2e/fixtures/test.ts) fails any request that leaves the fixture origin,
 * so no tile, Nominatim or drops request reaches the internet.
 */
const PORT = Number(process.env.E2E_PORT || 5208);
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e/nearby-specs',
  outputDir: './test-results/nearby',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `${ORIGIN}/pokedex/`,
    serviceWorkers: 'block',
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: 'node e2e/fixtures/server.js',
    url: `${ORIGIN}/pokedex/`,
    env: { PORT: String(PORT), BUILD_DIR: 'build-e2e-nearby' },
    reuseExistingServer: false,
    timeout: 30000
  }
});
