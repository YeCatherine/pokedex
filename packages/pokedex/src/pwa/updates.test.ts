import {
  applyUpdate,
  getWaitingWorker,
  offerUpdate,
  reloadWhenControllerChanges,
  resetUpdatesForTests,
  subscribeUpdate
} from './updates';

/** A ServiceWorkerContainer with a controller that tests can change. */
const fakeContainer = (controlled: boolean) => {
  const listeners: Array<() => void> = [];
  const container = {
    controller: controlled ? ({} as ServiceWorker) : null,
    addEventListener: (type: string, listener: () => void) => type === 'controllerchange' && listeners.push(listener)
  };
  const change = () => {
    container.controller = {} as ServiceWorker;
    listeners.forEach((listener) => listener());
  };
  return { container: container as unknown as ServiceWorkerContainer, change };
};

describe('update offer', () => {
  beforeEach(resetUpdatesForTests);

  test('a waiting worker is offered to subscribers, and accepting tells it to take over', () => {
    const seen: Array<ServiceWorker | null> = [];
    const unsubscribe = subscribeUpdate(() => seen.push(getWaitingWorker()));
    expect(getWaitingWorker()).toBeNull();
    const postMessage = vi.fn();
    const worker = { postMessage } as unknown as ServiceWorker;
    offerUpdate(worker);
    expect(seen).toEqual([worker]);
    applyUpdate();
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    unsubscribe();
  });

  test('accepting with nothing waiting does nothing', () => {
    expect(() => applyUpdate()).not.toThrow();
  });
});

describe('reload on a new controller', () => {
  test('a page that was controlled reloads once when a new worker takes over', () => {
    const { container, change } = fakeContainer(true);
    const reload = vi.fn();
    reloadWhenControllerChanges(container, reload);
    change();
    change();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('the first install (no controller yet) does not reload; a later update does', () => {
    const { container, change } = fakeContainer(false);
    const reload = vi.fn();
    reloadWhenControllerChanges(container, reload);
    change();
    expect(reload).not.toHaveBeenCalled();
    change();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
