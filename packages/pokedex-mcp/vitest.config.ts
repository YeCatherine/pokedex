import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'evals/**/*.test.ts'],
    environment: 'node',
    globals: true,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      exclude: ['src/cli.ts'],
      reportsDirectory: 'coverage',
      // The measured level rounded down: coverage may rise, never fall.
      thresholds: { statements: 99, branches: 85, functions: 95, lines: 99 }
    }
  }
});
