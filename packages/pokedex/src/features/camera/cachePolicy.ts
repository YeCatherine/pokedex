/**
 * What the service worker keeps for the Camera page. None of it is
 * precached: it downloads only when someone opens "Who is this?" or "Read my
 * card" and opts in, and is then served from CAMERA_RUNTIME_CACHE, offline
 * too. (Model weights live in Transformers.js' own cache; Tesseract keeps its
 * language data in IndexedDB.)
 */
import { CAMERA_RUNTIME_CACHE } from './clip/protocol';

export { CAMERA_RUNTIME_CACHE };

const CAMERA_FILES = {
  clip: [
    // The CLIP worker chunk (Vite names it after the source file).
    /\/assets\/clip\.worker-[^/]+\.js$/,
    // The photo index (its small .json is precached with the build and names the .bin's version).
    /\/clip-index\.bin$/
  ],
  reader: [
    // Tesseract.js' worker script and its WebAssembly core, copied into the build as assets.
    /\/assets\/worker\.min-[^/]+\.js$/,
    /\/assets\/tesseract-core[^/]*\.js$/
  ]
};
export type CameraFeature = keyof typeof CAMERA_FILES;

const matches = (url: URL, patterns: RegExp[]) => patterns.some((pattern) => pattern.test(url.pathname));

export const isCameraRuntime = (url: URL, method: string, origin: string): boolean =>
  method === 'GET' && url.origin === origin && matches(url, Object.values(CAMERA_FILES).flat());

/** Deletes one feature's files from the shared cache; the other feature keeps working offline. */
export const forgetCameraFiles = async (feature: CameraFeature): Promise<void> => {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(CAMERA_RUNTIME_CACHE);
  const requests = await cache.keys();
  await Promise.all(requests.filter((r) => matches(new URL(r.url), CAMERA_FILES[feature])).map((r) => cache.delete(r)));
};
