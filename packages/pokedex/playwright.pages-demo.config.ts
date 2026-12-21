import { defineConfig, devices } from '@playwright/test';

/**
 * The static GitHub Pages demo (build-pages/, from `pnpm build:pages-demo`),
 * served exactly like Pages serves it at /pokedex-monorepo/: a plain static
 * host (no API, sprite or fixture routes), 404.html for anything missing.
 * `pnpm e2e:pages-demo` builds it and runs e2e/pages-demo/.
 */
const PORT = Number(process.env.E2E_PAGES_DEMO_PORT || 7743);
const BASE = (process.env.PUBLIC_BASE || '/pokedex-monorepo/').replace(/\/?$/, '/');

export default defineConfig({
  testDir: './e2e/pages-demo',
  outputDir: './test-results/pages-demo',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    baseURL: `http://127.0.0.1:${PORT}${BASE}`,
    serviceWorkers: 'block',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'node e2e/fixtures/server.js',
    url: `http://127.0.0.1:${PORT}${BASE}`,
    env: {
      PORT: String(PORT),
      BUILD_DIR: 'build-pages',
      BASE_PATH: BASE,
      STATIC_ONLY: '1',
      STATIC_HOST: 'gh-pages'
    },
    reuseExistingServer: false,
    timeout: 30000
  }
});
