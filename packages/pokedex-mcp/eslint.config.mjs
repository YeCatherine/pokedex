// ESLint flat config for @pokedex/mcp (the MCP server in front of the GraphQL gateway).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import moduleBoundaries from '../../eslint.config.boundaries.mjs';

export default tseslint.config(
  { ignores: ['coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  moduleBoundaries
);
