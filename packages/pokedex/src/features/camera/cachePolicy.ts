/**
 * What the service worker keeps for the Camera page. None of it is
 * precached: it downloads only when someone opens "Who is this?" and opts
 * in, and is then served from CAMERA_RUNTIME_CACHE, offline too. (Model
 * weights live in Transformers.js' own cache.)
 */
export { CAMERA_RUNTIME_CACHE } from './clip/protocol';

const CAMERA_FILES = [
  // The CLIP worker chunk (Vite names it after the source file).
  /\/assets\/clip\.worker-[^/]+\.js$/,
  // The photo index (its small .json is precached with the build and names the .bin's version).
  /\/clip-index\.bin$/
];

export const isCameraRuntime = (url: URL, method: string, origin: string): boolean =>
  method === 'GET' && url.origin === origin && CAMERA_FILES.some((pattern) => pattern.test(url.pathname));
