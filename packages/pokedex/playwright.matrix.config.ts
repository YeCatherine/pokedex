import { defineConfig, devices } from '@playwright/test';

/**
 * Browser matrix (P20): the main journeys in Chromium, WebKit and Firefox at
 * 360, 390, 768 and 1440 CSS px, in both themes, against the offline
 * fixture build. Screenshots go to MATRIX_SHOTS when it is set.
 *
 *   yarn e2e:build:current && npx playwright install chromium webkit firefox
 *   npx playwright test -c playwright.matrix.config.ts
 */
const PORT = Number(process.env.E2E_PORT || 5207);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const WIDTHS = [360, 390, 768, 1440];
const BROWSERS = [
  { name: 'chromium', device: devices['Desktop Chrome'] },
  { name: 'webkit', device: devices['Desktop Safari'] },
  { name: 'firefox', device: devices['Desktop Firefox'] }
];

export default defineConfig({
  testDir: './e2e/matrix',
  outputDir: './test-results-matrix',
  fullyParallel: true,
  retries: 0,
  workers: 4,
  reporter: [['list']],
  use: { baseURL: `${ORIGIN}/pokedex/`, serviceWorkers: 'block', trace: 'retain-on-failure' },
  projects: BROWSERS.flatMap(({ name, device }) =>
    WIDTHS.map((width) => ({
      name: `${name}-${width}`,
      use: { ...device, viewport: { width, height: width < 768 ? 800 : 900 } }
    }))
  ),
  webServer: {
    command: 'node e2e/fixtures/server.js',
    url: `${ORIGIN}/pokedex/`,
    env: { PORT: String(PORT), BUILD_DIR: process.env.E2E_BUILD_DIR || 'build-e2e' },
    reuseExistingServer: false,
    timeout: 30000
  }
});
