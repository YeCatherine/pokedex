import { act, renderHook, waitFor } from '@testing-library/react';
import type { FromWorker, ToWorker } from './protocol';
import useClipModel, { INSTALLED_KEY, type WorkerLike } from './useClipModel';

/** A worker double: records what the page sends and lets the test answer. */
const fakeWorker = () => {
  const sent: ToWorker[] = [];
  const worker: WorkerLike & { reply: (m: FromWorker) => void; terminated: boolean } = {
    onmessage: null,
    terminated: false,
    postMessage: (m) => sent.push(m),
    terminate() {
      this.terminated = true;
    },
    reply(m) {
      this.onmessage?.({ data: m } as MessageEvent<FromWorker>);
    }
  };
  return { worker, sent };
};

const pixels = { data: new Uint8ClampedArray(4), width: 1, height: 1 };

beforeEach(() => window.localStorage.clear());

test('downloads nothing until install, then reports progress and readiness', async () => {
  const { worker, sent } = fakeWorker();
  const { result } = renderHook(() => useClipModel({ createWorker: () => worker, indexUrl: '/idx.bin' }));
  expect(result.current.state).toEqual({ status: 'off' });
  expect(sent).toEqual([]);

  act(() => result.current.install());
  expect(window.localStorage.getItem(INSTALLED_KEY)).toBe('installed');
  expect(sent[0]).toMatchObject({ type: 'load', indexUrl: '/idx.bin' });

  act(() => worker.reply({ type: 'progress', loaded: 10, total: 100 }));
  expect(result.current.state).toEqual({ status: 'downloading', loaded: 10, total: 100 });

  act(() => worker.reply({ type: 'ready', device: 'webgpu', ms: 1200, species: 1025 }));
  expect(result.current.state).toEqual({ status: 'ready', device: 'webgpu', loadMs: 1200, species: 1025 });
});

test('loads again without asking when installed earlier', () => {
  window.localStorage.setItem(INSTALLED_KEY, 'installed');
  const { worker, sent } = fakeWorker();
  renderHook(() => useClipModel({ createWorker: () => worker, indexUrl: '/idx.bin', modelHost: '/models/' }));
  expect(sent[0]).toMatchObject({ type: 'load', modelHost: '/models/' });
});

test('search sends the pixels and resolves with the hits of that request', async () => {
  const { worker, sent } = fakeWorker();
  const { result } = renderHook(() => useClipModel({ createWorker: () => worker, indexUrl: '/idx.bin' }));
  act(() => result.current.install());
  act(() => worker.reply({ type: 'ready', device: 'wasm', ms: 1, species: 3 }));

  let found: Awaited<ReturnType<typeof result.current.search>> | undefined;
  const pending = result.current.search(pixels, 5).then((r) => (found = r));
  const request = sent.find((m) => m.type === 'search') as Extract<ToWorker, { type: 'search' }>;
  expect(request).toMatchObject({ k: 5, image: pixels });
  act(() => worker.reply({ type: 'results', id: request.id, hits: [{ speciesId: 25, score: 0.9 }], ms: 40 }));
  await pending;
  expect(found).toEqual({ hits: [{ speciesId: 25, score: 0.9 }], ms: 40 });
});

test('a failed search rejects instead of hanging', async () => {
  const { worker, sent } = fakeWorker();
  const { result } = renderHook(() => useClipModel({ createWorker: () => worker, indexUrl: '/idx.bin' }));
  act(() => result.current.install());
  act(() => worker.reply({ type: 'ready', device: 'wasm', ms: 1, species: 3 }));
  const pending = result.current.search(pixels, 5);
  const request = sent.find((m) => m.type === 'search') as Extract<ToWorker, { type: 'search' }>;
  act(() => worker.reply({ type: 'error', id: request.id, message: 'bad image' }));
  await expect(pending).rejects.toThrow('bad image');
  // A search error does not take the model down.
  expect(result.current.state.status).toBe('ready');
});

test('a load error is shown, and remove forgets the install and stops the worker', async () => {
  const { worker } = fakeWorker();
  const { result } = renderHook(() => useClipModel({ createWorker: () => worker, indexUrl: '/idx.bin' }));
  act(() => result.current.install());
  act(() => worker.reply({ type: 'error', message: 'no network' }));
  expect(result.current.state).toEqual({ status: 'error', message: 'no network' });

  await act(() => result.current.remove());
  expect(window.localStorage.getItem(INSTALLED_KEY)).toBeNull();
  expect(worker.terminated).toBe(true);
  await waitFor(() => expect(result.current.state).toEqual({ status: 'off' }));
});

test('search before the model is ready rejects', async () => {
  const { worker } = fakeWorker();
  const { result } = renderHook(() => useClipModel({ createWorker: () => worker, indexUrl: '/idx.bin' }));
  await expect(result.current.search(pixels, 5)).rejects.toThrow(/not ready/);
});
