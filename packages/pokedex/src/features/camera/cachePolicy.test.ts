import { isCameraRuntime } from './cachePolicy';

const origin = 'https://example.test';
const url = (path: string) => new URL(path, origin);

test('caches the camera worker, and the index once used', () => {
  expect(isCameraRuntime(url('/pokedex/assets/clip.worker-AbC123.js'), 'GET', origin)).toBe(true);
  expect(isCameraRuntime(url('/pokedex/clip-index.bin'), 'GET', origin)).toBe(true);
  expect(isCameraRuntime(url('/pokedex/clip-index.bin?v=0123abcd'), 'GET', origin)).toBe(true);
});

test('leaves everything else to the other routes', () => {
  expect(isCameraRuntime(url('/pokedex/assets/index-abc.js'), 'GET', origin)).toBe(false);
  expect(isCameraRuntime(url('/pokedex/assets/semantic.worker-abc.js'), 'GET', origin)).toBe(false);
  // Precached with the build instead, so it changes with each release.
  expect(isCameraRuntime(url('/pokedex/clip-index.json'), 'GET', origin)).toBe(false);
  expect(isCameraRuntime(url('/pokedex/clip-index.bin'), 'POST', origin)).toBe(false);
  expect(isCameraRuntime(new URL('https://elsewhere.test/pokedex/clip-index.bin'), 'GET', origin)).toBe(false);
});
