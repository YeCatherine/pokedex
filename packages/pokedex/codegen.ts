import type { CodegenConfig } from '@graphql-codegen/cli';

/**
 * Typed GraphQL documents for the app. The schema is the pokedex-api
 * contract; `pnpm codegen` regenerates ../pokedex-core/src/gql/, `pnpm codegen:check` fails
 * when a query or the schema changed without regenerating.
 */
const config: CodegenConfig = {
  schema: '../pokedex-api/src/graphql/schema.graphql',
  documents: ['src/**/*.{ts,tsx}', '../pokedex-core/src/**/*.ts', '!../pokedex-core/src/gql/**/*'],
  ignoreNoDocuments: false,
  generates: {
    '../pokedex-core/src/gql/': {
      preset: 'client',
      presetConfig: { fragmentMasking: false },
      // Documents are plain strings: no GraphQL runtime ships in the bundle.
      config: { documentMode: 'string', useTypeImports: true, enumsAsTypes: true, avoidOptionals: true }
    }
  }
};

export default config;
