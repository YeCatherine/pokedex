import { defineConfig } from '@playwright/test';

/**
 * The recorded product tour, on real Pokémon. It drives the app that
 * `pnpm start` serves (production build, PokéAPI data, every service), so
 * start that first; `pnpm demo:record` then runs the tour with video on, a
 * phone-size pass for stills, and writes docs/demo/.
 *
 * DEMO_URL and DEMO_API point it at another stack (defaults: pnpm start's
 * ports from scripts/ports.mjs).
 */
const APP = process.env.DEMO_URL ?? 'http://localhost:5200/pokedex/';

export default defineConfig({
  testDir: './e2e/demo',
  testIgnore: /live-tour\.spec\.ts/,
  outputDir: './test-results/demo',
  timeout: 240000,
  expect: { timeout: 30000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: APP,
    serviceWorkers: 'block',
    actionTimeout: 30000,
    navigationTimeout: 60000
  },
  projects: [
    {
      name: 'demo-desktop',
      testMatch: /tour\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 800 },
        colorScheme: 'dark',
        video: { mode: 'on', size: { width: 1280, height: 800 } }
      }
    },
    {
      name: 'demo-phone',
      testMatch: /phone\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true
      }
    }
  ]
});
