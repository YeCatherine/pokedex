// ESLint flat config for the Expo app (app/, src/, scripts).
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import moduleBoundaries from '../eslint.config.boundaries.mjs';

export default tseslint.config(
  { ignores: ['node_modules/**', 'vendor/**', '.expo/**', 'dist/**', 'android/**', 'ios/**', 'maestro/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  moduleBoundaries,
  {
    files: ['app/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser, __DEV__: 'readonly' } },
    rules: { ...reactHooks.configs.recommended.rules }
  },
  {
    files: ['*.config.{js,mjs,ts}', 'metro.config.js', 'scripts/**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  }
);
