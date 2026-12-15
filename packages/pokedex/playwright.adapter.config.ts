import { defineConfig, devices } from '@playwright/test';
import { ADAPTER_ORIGIN, APP_ORIGIN, APP_PORT, ADAPTER_PORT } from './e2e/fixtures/adapter-test';

/**
 * The app running against pokedex-api, fully offline:
 *
 *   browser -> APP_ORIGIN      fixture server: app build, sprites, logo
 *   browser -> ADAPTER_ORIGIN  pokedex-api: GraphQL catalog/detail, REST for the rest
 *   pokedex-api -> APP_ORIGIN/api/v2/  the fixture server doubles as the PokeAPI upstream
 *
 * `yarn e2e:adapter` builds the adapter and an app build pointed at it, then
 * runs these specs. Faults are injected into the upstream, so tests run one
 * at a time; adapter caching is off so every page load reaches the upstream.
 */
export default defineConfig({
  testDir: './e2e/adapter-specs',
  outputDir: './test-results/adapter',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `${APP_ORIGIN}/pokedex/`,
    serviceWorkers: 'block',
    trace: 'retain-on-failure'
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } }
  ],
  webServer: [
    {
      command: 'node e2e/fixtures/server.js',
      url: `${APP_ORIGIN}/pokedex/`,
      env: { PORT: String(APP_PORT), BUILD_DIR: 'build-e2e-adapter', FIXTURE_FAULTS: '1' },
      reuseExistingServer: false,
      timeout: 30000
    },
    {
      command: 'node ../pokedex-api/dist/main.js',
      url: `${ADAPTER_ORIGIN}/health`,
      env: {
        PORT: String(ADAPTER_PORT),
        HOST: '127.0.0.1',
        POKEAPI_UPSTREAM_URL: `${APP_ORIGIN}/api/v2/`,
        CORS_ORIGINS: APP_ORIGIN,
        CACHE_TTL_MS: '0',
        RATE_LIMIT: '100000'
      },
      reuseExistingServer: false,
      timeout: 30000
    }
  ]
});
