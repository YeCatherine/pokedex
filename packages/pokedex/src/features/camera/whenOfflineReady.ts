/** Long enough for a first visit to register its service worker; short enough not to feel stuck. */
const PATIENCE_MS = 3000;

/**
 * Runs `start` once the service worker sees this page's requests, so what an
 * opt-in downloads is kept for offline use. On a first visit the worker
 * takes over a moment after the page loads; a download begun before that
 * would work now but be missing offline. Starts at once when the page is
 * already controlled or has no service worker, and after a few seconds in
 * any case. Returns a function that cancels a start still waiting.
 */
export const whenOfflineReady = (start: () => void, patienceMs = PATIENCE_MS): (() => void) => {
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  if (!sw || sw.controller || !import.meta.env.PROD) {
    start();
    return () => undefined;
  }
  const stopWaiting = () => {
    clearTimeout(timer);
    sw.removeEventListener('controllerchange', go);
  };
  const go = () => {
    stopWaiting();
    start();
  };
  const timer = setTimeout(go, patienceMs);
  sw.addEventListener('controllerchange', go);
  return stopWaiting;
};
