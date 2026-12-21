module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  preset: 'ts-jest',
  moduleFileExtensions: ['ts', 'js', 'json'],
  collectCoverageFrom: ['src/**/*.ts'],
  coverageProvider: 'v8',
  coverageReporters: ['text-summary', 'lcov'],
  // The measured level rounded down: coverage may rise, never fall. Raise these with it.
  coverageThreshold: { global: { statements: 98, branches: 85, functions: 97, lines: 98 } }
};
