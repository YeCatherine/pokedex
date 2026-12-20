module.exports = {
  env: {
    browser: true,
    es2021: true
  },
  overrides: [
    { files: ['**/*.test.tsx', '**/*.test.ts'], env: { jest: true } }
  ],
  extends: [
    'plugin:react/recommended',
    'airbnb',
    'plugin:prettier/recommended',
    'plugin:import/typescript'
  ],
  settings: {
    'import/resolver': {
      typescript: {
        alwaysTryTypes: true
      }
    }
  },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaFeatures: {
      jsx: true
    },
    ecmaVersion: 'latest',
    sourceType: 'module'
  },
  plugins: ['react', '@typescript-eslint', 'prettier', 'jest'],
  rules: {
    'react/require-default-props': ['error', { functions: 'defaultArguments' }],
    'prettier/prettier': ['error'],
    'react/prop-types': 'off',
    'react/jsx-no-constructed-context-values': 'off',
    'no-console': 'off',
    'react/jsx-filename-extension': [
      'warn',
      { extensions: ['.js', '.jsx', '.ts', '.tsx'] }],
    'import/extensions': [
      'error',
      'ignorePackages',
      {
        js: 'never',
        jsx: 'never',
        ts: 'never',
        tsx: 'never'
      }
    ],
    'import/no-extraneous-dependencies': [
      'error',
      {
        devDependencies: ['**/*.test.tsx', '**/*.test.ts', '**/setupTests.ts', '**/*.stories.*', '**/.storybook/**/*.*'],
        peerDependencies: true
      }
    ],
    'import/no-named-as-default': 'off',
    'import/no-cycle': 'off',
    'react/function-component-definition': 'off',
    'import/prefer-default-export': 'off',
    'no-shadow': 'off',
    '@typescript-eslint/no-shadow': ['error'],
    'no-unused-vars': 'off',
    '@typescript-eslint/no-unused-vars': ['error'],
    'react/jsx-props-no-spreading': 'off'
  }
}
