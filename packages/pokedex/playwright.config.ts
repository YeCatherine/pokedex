import { defineConfig, devices } from '@playwright/test';

/**
 * Offline browser tests for the Pokédex app.
 *
 * `yarn e2e` builds the app against the local fixture server (see
 * e2e/fixtures/server.js) and runs these specs. Every request that leaves
 * the fixture origin fails the test (see e2e/fixtures/test.ts).
 */
const PORT = Number(process.env.E2E_PORT || 5207);
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e/specs',
  outputDir: './test-results',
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
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: 'node e2e/fixtures/server.js',
    url: `${ORIGIN}/pokedex/`,
    env: { PORT: String(PORT), BUILD_DIR: process.env.E2E_BUILD_DIR || 'build-e2e' },
    reuseExistingServer: false,
    timeout: 30000
  }
});
