// ESLint flat config for the PokéDex app (src, e2e tests, tool configs).
import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'build*/**',
      'coverage/**',
      'docs/**',
      'public/**',
      'vendor/**',
      'src/gql/**',
      'test-results/**',
      'playwright-report/**',
      'cypress/**'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      // A scrollable region must be focusable so keyboard users can scroll it
      // (axe: scrollable-region-focusable); it carries role="region" and a name.
      'jsx-a11y/no-noninteractive-tabindex': ['error', { roles: ['region'], tags: [] }]
    }
  },
  {
    // Feature pages speak the chosen language: words go through t() / useT()
    // (src/i18n), never as bare JSX text or literal labels. Text that is
    // deliberately English carries lang="en" and comes from a constant.
    // The ignored files predate the rule: compare, describe and Ask's panel are
    // still English-only; SmartSearch.tsx only shows the "Esc" key cap.
    files: ['src/features/**/*.tsx'],
    ignores: [
      'src/features/**/*.test.tsx',
      'src/features/compare/**',
      'src/features/describe/**',
      'src/features/smart-search/ask/**',
      'src/features/smart-search/SmartSearch.tsx'
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXText[value=/\\p{L}/u]',
          message: 'Bare text in JSX: put it in src/i18n/messages and render t(key).'
        },
        {
          selector: 'JSXExpressionContainer > Literal[value=/\\p{L}/u]',
          message: 'Literal text in JSX: put it in src/i18n/messages and render t(key).'
        },
        {
          selector:
            'JSXAttribute[name.name=/^(aria-label|aria-description|title|placeholder|alt|label|description|retryLabel)$/] > Literal[value=/\\p{L}/u]',
          message: 'Literal label: put it in src/i18n/messages and pass t(key).'
        }
      ]
    }
  },
  {
    // Test doubles stand in for loosely typed third-party payloads.
    files: ['src/**/*.test.{ts,tsx}', 'e2e/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' }
  },
  {
    files: ['src/service-worker.ts'],
    languageOptions: { globals: { ...globals.serviceworker } }
  },
  {
    files: [
      'e2e/**/*.{ts,js,cjs}',
      'bench/**/*.{js,cjs}',
      '*.config.{ts,js,mjs}',
      'lighthouserc.cjs',
      'scripts/**/*.{js,cjs,mjs}'
    ],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    // The benchmark runs these callbacks inside the page.
    files: ['bench/**/*.{js,cjs}'],
    languageOptions: { globals: { ...globals.browser } }
  },
  {
    files: ['**/*.cjs', 'e2e/fixtures/**/*.js'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  }
);
