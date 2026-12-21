// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom/vitest';

// The collection store caches its snapshot at module level; start each test fresh.
import { resetCollectionForTests } from './shared/data/collection';
beforeEach(() => {
  resetCollectionForTests();
});
