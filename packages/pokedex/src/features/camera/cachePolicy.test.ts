import { CAMERA_RUNTIME_CACHE, forgetCameraFiles, isCameraRuntime } from './cachePolicy';

const origin = 'https://example.test';
const url = (path: string) => new URL(path, origin);

test('caches the camera worker, the index and the text reader once used', () => {
  expect(isCameraRuntime(url('/pokedex/assets/clip.worker-AbC123.js'), 'GET', origin)).toBe(true);
  expect(isCameraRuntime(url('/pokedex/clip-index.bin'), 'GET', origin)).toBe(true);
  expect(isCameraRuntime(url('/pokedex/clip-index.bin?v=0123abcd'), 'GET', origin)).toBe(true);
  expect(isCameraRuntime(url('/pokedex/assets/worker.min-x1y2.js'), 'GET', origin)).toBe(true);
  expect(isCameraRuntime(url('/pokedex/assets/tesseract-core-simd-lstm.wasm-9f8e.js'), 'GET', origin)).toBe(true);
});

test('leaves everything else to the other routes', () => {
  expect(isCameraRuntime(url('/pokedex/assets/index-abc.js'), 'GET', origin)).toBe(false);
  expect(isCameraRuntime(url('/pokedex/assets/semantic.worker-abc.js'), 'GET', origin)).toBe(false);
  // Precached with the build instead, so it changes with each release.
  expect(isCameraRuntime(url('/pokedex/clip-index.json'), 'GET', origin)).toBe(false);
  expect(isCameraRuntime(url('/pokedex/clip-index.bin'), 'POST', origin)).toBe(false);
  expect(isCameraRuntime(new URL('https://elsewhere.test/pokedex/clip-index.bin'), 'GET', origin)).toBe(false);
});

test('removing one feature leaves the other one cached', async () => {
  const urls = [
    url('/pokedex/assets/clip.worker-A.js').href,
    url('/pokedex/clip-index.bin?v=1').href,
    url('/pokedex/assets/worker.min-B.js').href,
    url('/pokedex/assets/tesseract-core-simd-lstm.wasm-C.js').href
  ];
  const kept = new Set(urls);
  const cache = {
    keys: async () => [...kept].map((u) => ({ url: u })),
    delete: async (r: { url: string }) => kept.delete(r.url)
  };
  const open = vi.fn(async () => cache);
  vi.stubGlobal('caches', { open });
  await forgetCameraFiles('clip');
  expect(open).toHaveBeenCalledWith(CAMERA_RUNTIME_CACHE);
  expect([...kept]).toEqual(urls.slice(2));
  await forgetCameraFiles('reader');
  expect([...kept]).toEqual([]);
  vi.unstubAllGlobals();
});
