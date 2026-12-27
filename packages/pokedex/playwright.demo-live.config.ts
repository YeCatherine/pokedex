import { defineConfig } from '@playwright/test';
import pages from './playwright.pages-demo.config';

/** Explicitly live recording: the public demo reads real Pokémon and artwork. */
export default defineConfig({
  ...pages,
  testDir: './e2e/demo',
  testMatch: /live-tour\.spec\.ts/,
  outputDir: './test-results/demo-live',
  workers: 1,
  fullyParallel: false,
  timeout: 180000,
  expect: { timeout: 30000 },
  projects: [{ name: 'demo-desktop' }],
  use: {
    ...pages.use,
    // Trace screenshots cap Chromium's shared screencast at 800px.
    trace: 'off',
    colorScheme: 'dark'
  }
});
