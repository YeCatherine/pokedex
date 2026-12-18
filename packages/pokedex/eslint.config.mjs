// ESLint flat config for the PokéDex app (src, e2e tests, tool configs).
import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "build*/**",
      "coverage/**",
      "docs/**",
      "public/**",
      "vendor/**",
      "src/gql/**",
      "test-results/**",
      "playwright-report/**",
      "cypress/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks, "jsx-a11y": jsxA11y },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      // A scrollable region must be focusable so keyboard users can scroll it
      // (axe: scrollable-region-focusable); it carries role="region" and a name.
      "jsx-a11y/no-noninteractive-tabindex": [
        "error",
        { roles: ["region"], tags: [] },
      ],
    },
  },
  {
    // Test doubles stand in for loosely typed third-party payloads.
    files: ["src/**/*.test.{ts,tsx}", "e2e/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    files: ["src/service-worker.ts"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: [
      "e2e/**/*.{ts,js,cjs}",
      "bench/**/*.{js,cjs}",
      "*.config.{ts,js,mjs}",
      "scripts/**/*.{js,cjs,mjs}",
    ],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // The benchmark runs these callbacks inside the page.
    files: ["bench/**/*.{js,cjs}"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["**/*.cjs", "e2e/fixtures/**/*.js"],
    languageOptions: { sourceType: "commonjs" },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
