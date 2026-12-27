import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Every screen and module, tested or not: the React Native views have no
      // test renderer here yet, so the gate starts low and only moves up.
      include: ["src/**", "app/**"],
      reportsDirectory: "coverage",
      // The measured level rounded down: coverage may rise, never fall. Raise these with it.
      thresholds: { statements: 18, branches: 85, functions: 64, lines: 18 },
    },
  },
});
