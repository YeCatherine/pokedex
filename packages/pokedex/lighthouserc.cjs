/**
 * Lighthouse CI for the Pokédex web app: the offline fixture build
 * (build-e2e, 30 original creatures, no network) served by the e2e fixture
 * server, three runs per page, mobile emulation with simulated throttling.
 * Budgets sit just above what this build measured. A change that makes a
 * page heavier, shifts its layout or loses accessibility fails `pnpm perf`;
 * score and LCP only warn because simulated timings vary with machine load.
 *
 *   pnpm e2e:build:current && pnpm perf
 *
 * Chrome: CHROME_PATH, or Playwright's Chromium (pnpm e2e:install).
 */
const port = process.env.LHCI_PORT || '5231';
const base = `http://127.0.0.1:${port}/pokedex`;

module.exports = {
  ci: {
    collect: {
      startServerCommand: `PORT=${port} BUILD_DIR=build-e2e node e2e/fixtures/server.js`,
      startServerReadyPattern: 'http',
      url: [`${base}/`, `${base}/pokemon/ripplet`, `${base}/compare`],
      numberOfRuns: 3,
      settings: {
        chromeFlags: '--headless=new --no-sandbox',
        // Budgets are for a first visit. The service worker is blocked: with it,
        // Lighthouse waits out its 45 s load timeout ("page loaded too slowly")
        // although the worker's own requests finish within 0.4 s. Offline and
        // update behaviour are covered by the e2e tests instead.
        blockedUrlPatterns: ['*service-worker.js*']
      }
    },
    assert: {
      assertions: {
        // Hard budgets: these do not depend on how busy the machine is.
        'categories:accessibility': ['error', { minScore: 1 }],
        'categories:best-practices': ['error', { minScore: 1 }],
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
        // Measured 255-264 KB of script and 431-478 KB in total (transfer).
        'resource-summary:script:size': ['error', { maxNumericValue: 280 * 1024 }],
        'total-byte-weight': ['error', { maxNumericValue: 500 * 1024 }],
        // Timing-based: simulated throttling still varies with machine load,
        // so these warn instead of failing. Measured 0.88-0.89 and 3.65-3.78 s.
        'categories:performance': ['warn', { minScore: 0.85 }],
        'largest-contentful-paint': ['warn', { maxNumericValue: 4500 }]
      }
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' }
  }
};
