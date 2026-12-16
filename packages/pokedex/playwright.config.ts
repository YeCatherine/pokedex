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
/** Second server for the same build, with GitHub Pages semantics (no SPA fallback). */
const PAGES_PORT = Number(process.env.E2E_PAGES_PORT || 5206);
const PAGES_ORIGIN = `http://127.0.0.1:${PAGES_PORT}`;
const BUILD_DIR = process.env.E2E_BUILD_DIR || 'build-e2e';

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
    {
      name: 'desktop-chromium',
      // compare-remote.spec.ts needs the remote build: playwright.remote.config.ts.
      testIgnore: /(static-host|compare-remote)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }
    },
    {
      name: 'mobile-chromium',
      // compare-remote.spec.ts needs the remote build: playwright.remote.config.ts.
      testIgnore: /(static-host|compare-remote)\.spec\.ts/,
      use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } }
    },
    {
      name: 'github-pages',
      testMatch: /static-host\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: `${PAGES_ORIGIN}/pokedex/` }
    }
  ],
  webServer: [
    {
      command: 'node e2e/fixtures/server.js',
      url: `${ORIGIN}/pokedex/`,
      env: { PORT: String(PORT), BUILD_DIR },
      reuseExistingServer: false,
      timeout: 30000
    },
    {
      command: 'node e2e/fixtures/server.js',
      url: `${PAGES_ORIGIN}/pokedex/`,
      env: { PORT: String(PAGES_PORT), BUILD_DIR, STATIC_HOST: 'gh-pages' },
      reuseExistingServer: false,
      timeout: 30000
    }
  ]
});
