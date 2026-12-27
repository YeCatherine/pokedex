import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests for the Camera page (photo search and card reader):
 *
 *   node scripts/vision-cache.mjs     fills the cache once (needs the network)
 *   pnpm e2e:camera                   builds the app and runs the specs
 *
 * They use the real CLIP model and the real text reader, so they stay out of
 * `pnpm e2e`. Model files, sprites and language data are served from the
 * cache outside the repo (VISION_CACHE, default ~/.cache/pokedex-vision) by
 * e2e/camera/server.mjs; a request that leaves that server fails the test.
 */
const PORT = Number(process.env.E2E_CAMERA_PORT || 7250);
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e/camera',
  outputDir: './test-results/camera',
  // One model in one browser at a time: downloads and inference are heavy.
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  use: {
    baseURL: `${ORIGIN}/pokedex/`,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 900 }
  },
  webServer: {
    command: 'node e2e/camera/server.mjs',
    url: `${ORIGIN}/pokedex/`,
    env: { PORT: String(PORT), BUILD_DIR: process.env.E2E_CAMERA_BUILD || 'build-e2e-camera' },
    reuseExistingServer: false,
    timeout: 30_000
  }
});
