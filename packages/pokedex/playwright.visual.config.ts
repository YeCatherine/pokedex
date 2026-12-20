import { defineConfig, devices } from '@playwright/test';

/**
 * Visual regression: full-page screenshots of the main screens on the
 * offline fixture build (pnpm e2e:build:current first), compared pixel for
 * pixel with the committed baselines (one set per OS: fonts differ).
 * pnpm test:visual:update rewrites the baselines after a deliberate change.
 */
const PORT = Number(process.env.E2E_VISUAL_PORT || 5227);
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e/visual',
  outputDir: './test-results/visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{projectName}/{arg}{ext}',
  fullyParallel: true,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/visual/report.json' }]],
  expect: { toHaveScreenshot: { maxDiffPixels: 0, animations: 'disabled', caret: 'hide' } },
  use: { baseURL: `${ORIGIN}/pokedex/`, serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: {
    command: 'node e2e/fixtures/server.js',
    url: `${ORIGIN}/pokedex/`,
    env: { PORT: String(PORT), BUILD_DIR: process.env.E2E_BUILD_DIR || 'build-e2e' },
    reuseExistingServer: false,
    timeout: 30000
  }
});
