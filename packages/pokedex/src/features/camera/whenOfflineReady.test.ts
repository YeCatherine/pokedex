import { whenOfflineReady } from './whenOfflineReady';

/** A page whose service worker takes over when the test says so. */
const page = (controller: object | null) => {
  const container = Object.assign(new EventTarget(), { controller });
  vi.stubGlobal('navigator', { serviceWorker: container });
  return { takeOver: () => container.dispatchEvent(new Event('controllerchange')) };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('PROD', true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test('starts at once when the service worker is in charge, or there is none', () => {
  const start = vi.fn();
  page({});
  whenOfflineReady(start);
  vi.stubGlobal('navigator', {});
  whenOfflineReady(start);
  expect(start).toHaveBeenCalledTimes(2);
});

test('waits for the service worker to take over, then starts once', () => {
  const { takeOver } = page(null);
  const start = vi.fn();
  whenOfflineReady(start, 5000);
  expect(start).not.toHaveBeenCalled();
  takeOver();
  vi.advanceTimersByTime(6000);
  expect(start).toHaveBeenCalledTimes(1);
});

test('does not wait forever', () => {
  page(null);
  const start = vi.fn();
  whenOfflineReady(start, 5000);
  vi.advanceTimersByTime(4999);
  expect(start).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(start).toHaveBeenCalledTimes(1);
});

test('a cancelled start never runs', () => {
  const { takeOver } = page(null);
  const start = vi.fn();
  whenOfflineReady(start, 5000)();
  takeOver();
  vi.advanceTimersByTime(6000);
  expect(start).not.toHaveBeenCalled();
});
