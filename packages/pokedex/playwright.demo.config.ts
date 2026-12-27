import { defineConfig } from '@playwright/test';
import adapter from './playwright.adapter.config';

/**
 * The recorded product tour: the same offline stack as the adapter tests
 * (fixture server, pokedex-api, the Python search service and the Rust
 * drops service), one desktop browser with video on, and a phone-size pass
 * for screenshots. `pnpm demo:record` runs it and writes docs/demo/.
 */
export default defineConfig({
  ...adapter,
  testDir: './e2e/demo',
  testIgnore: /live-tour\.spec\.ts/,
  outputDir: './test-results/demo',
  timeout: 180000,
  reporter: [['list']],
  projects: [
    {
      name: 'demo-desktop',
      testMatch: /tour\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 800 },
        colorScheme: 'light',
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
