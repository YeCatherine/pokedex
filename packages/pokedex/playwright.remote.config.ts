import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { defineConfig, devices } from '@playwright/test';
import type { GuardOptions } from './e2e/fixtures/test';

/**
 * The app with Compare loaded from a separately served Module Federation
 * remote, fully offline:
 *
 *   browser -> APP_ORIGIN     fixture server: host build (build-e2e-remote), data, sprites
 *   browser -> REMOTE_ORIGIN  remote server: the Compare remote (build-remote), with faults
 *
 * `yarn e2e:remote` builds the remote and a host build pointed at it, then
 * runs the Compare specs (the same behaviour as the local feature) and the
 * remote's own specs (outage, timeout, retry, catalog during failure).
 * Faults are global to the remote server, so tests run one at a time.
 * Ports: E2E_REMOTE_APP_PORT / E2E_REMOTE_PORT (default 5201 / 5205).
 */
const APP_PORT = Number(process.env.E2E_REMOTE_APP_PORT || 5201);
const REMOTE_PORT = Number(process.env.E2E_REMOTE_PORT || 5205);
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const REMOTE_ORIGIN = `http://127.0.0.1:${REMOTE_PORT}`;
const BUILD_DIR = 'build-e2e-remote';

// The remote URL is baked into the host build: refuse a build made for another port.
const assets = join(__dirname, BUILD_DIR, 'assets');
if (existsSync(assets)) {
  const bundles = readdirSync(assets).filter((file) => file.endsWith('.js'));
  if (!bundles.some((file) => readFileSync(join(assets, file), 'utf8').includes(`${REMOTE_ORIGIN}/remoteEntry.js`))) {
    throw new Error(
      `${BUILD_DIR} was not built for ${REMOTE_ORIGIN}; run "E2E_REMOTE_PORT=${REMOTE_PORT} yarn e2e:remote:build" first.`
    );
  }
}

export default defineConfig<GuardOptions>({
  testDir: './e2e/specs',
  testMatch: /compare(-remote)?\.spec\.ts/,
  outputDir: './test-results/remote',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `${APP_ORIGIN}/pokedex/`,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    extraOrigins: [REMOTE_ORIGIN]
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: [
    {
      command: 'node e2e/fixtures/server.js',
      url: `${APP_ORIGIN}/pokedex/`,
      env: { PORT: String(APP_PORT), BUILD_DIR },
      reuseExistingServer: false,
      timeout: 30000
    },
    {
      command: 'node e2e/fixtures/remote-server.js',
      url: `${REMOTE_ORIGIN}/remoteEntry.js`,
      env: { PORT: String(REMOTE_PORT), REMOTE_DIR: 'build-remote', REMOTE_FAULTS: '1' },
      reuseExistingServer: false,
      timeout: 30000
    }
  ]
});
