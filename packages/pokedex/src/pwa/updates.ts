/**
 * Predictable upgrades. A new release's service worker installs in the
 * background and waits; nothing changes for open pages until the person
 * accepts. Accepting tells the waiting worker to take over (SKIP_WAITING),
 * and every open page reloads once when it does, so no page keeps running
 * old code against the new worker.
 */
let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();

export const subscribeUpdate = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The new release's worker, waiting for the person to accept it, or null. */
export const getWaitingWorker = (): ServiceWorker | null => waiting;

export const offerUpdate = (worker: ServiceWorker): void => {
  waiting = worker;
  listeners.forEach((listener) => listener());
};

/**
 * Accept the waiting release. The reload follows when it takes control.
 * (In Chromium, accepting while the page is still loading can leave the new
 * release waiting until the page next reloads; nothing breaks meanwhile.
 * See reloadWhenControllerChanges.)
 */
export const applyUpdate = (): void => {
  waiting?.postMessage({ type: 'SKIP_WAITING' });
};

/**
 * Reloads the page once when a new worker takes control of a page that
 * already had one. The first install also changes the controller (the
 * worker claims open pages), and must not reload.
 */
export const reloadWhenControllerChanges = (
  container: ServiceWorkerContainer,
  reload: () => void = () => window.location.reload()
): void => {
  let controlled = !!container.controller;
  let reloading = false;
  container.addEventListener('controllerchange', () => {
    if (!controlled) {
      controlled = true;
      return;
    }
    if (reloading) return;
    reloading = true;
    reload();
  });
};

export const resetUpdatesForTests = (): void => {
  waiting = null;
  listeners.clear();
};
