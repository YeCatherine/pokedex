import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { defineConfig, devices } from '@playwright/test';
import {
  ADAPTER_ORIGIN,
  APP_ORIGIN,
  APP_PORT,
  ADAPTER_PORT,
  DROPS_ORIGIN,
  DROPS_PORT,
  SEARCH_ORIGIN,
  SEARCH_PORT
} from './e2e/fixtures/adapter-test';

const BUILD_DIR = 'build-e2e-adapter';

/**
 * The adapter URL is baked into the build. A build made for another
 * E2E_ADAPTER_PORT would send every data request to the wrong port, so stop
 * here with the fix instead of failing every test on a blocked request.
 */
const assets = join(__dirname, BUILD_DIR, 'assets');
if (existsSync(assets)) {
  const bundles = readdirSync(assets).filter((file) => file.endsWith('.js'));
  if (!bundles.some((file) => readFileSync(join(assets, file), 'utf8').includes(`${ADAPTER_ORIGIN}/graphql`))) {
    throw new Error(
      `${BUILD_DIR} was not built for ${ADAPTER_ORIGIN}; run "E2E_ADAPTER_PORT=${ADAPTER_PORT} pnpm e2e:adapter:build" first.`
    );
  }
}

/**
 * The app running against pokedex-api, fully offline:
 *
 *   browser -> APP_ORIGIN      fixture server: app build, sprites, logo
 *   browser -> ADAPTER_ORIGIN  pokedex-api: GraphQL catalog/detail, REST for the rest
 *   pokedex-api -> APP_ORIGIN/api/v2/  the fixture server doubles as the PokeAPI upstream
 *   pokedex-api -> SEARCH_ORIGIN       services/search (Python, uv) for the Ask page
 *   pokedex-api -> DROPS_ORIGIN        services/drops-rs (Rust) for Drops nearby, clock pinned
 *
 * `pnpm e2e:adapter` builds the adapter and an app build pointed at it, then
 * runs these specs. Ports come from E2E_APP_PORT / E2E_ADAPTER_PORT (default
 * 5203 / 5204). Faults are injected into the upstream, so tests run one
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
      command: 'cargo run --release --quiet --manifest-path ../../services/drops-rs/Cargo.toml',
      url: `${DROPS_ORIGIN}/health`,
      env: { PORT: String(DROPS_PORT), DROPS_FIXED_NOW: '1800000000', DROPS_DB: ':memory:', DROPS_SEED: 'e2e' },
      reuseExistingServer: false,
      timeout: 300000
    },
    {
      command: `uv run --project ../../services/search uvicorn pokedex_search.app:app --host 127.0.0.1 --port ${SEARCH_PORT}`,
      url: `${SEARCH_ORIGIN}/health`,
      reuseExistingServer: false,
      timeout: 60000
    },
    {
      command: 'node e2e/fixtures/server.js',
      url: `${APP_ORIGIN}/pokedex/`,
      env: { PORT: String(APP_PORT), BUILD_DIR, FIXTURE_FAULTS: '1' },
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
        RATE_LIMIT: '100000',
        READ_BUDGET: '100000',
        // The suite uploads catalogues and polls Ops far faster than one
        // person would, from one address; the production limits have their
        // own API tests. Ops reads the search service fresh each time so a
        // spec sees the traffic it just made.
        CATALOGUE_UPLOAD_LIMIT: '100000',
        OPS_RATE_LIMIT: '100000',
        OPS_SEARCH_CACHE_MS: '0',
        SEARCH_SERVICE_URL: SEARCH_ORIGIN,
        DROPS_SERVICE_URL: DROPS_ORIGIN
      },
      reuseExistingServer: false,
      timeout: 30000
    }
  ]
});
