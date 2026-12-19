import { act, renderHook, waitFor } from '@testing-library/react';
import type { VisualIndex } from '@pokedex/core';
import useSemanticModel, { INSTALLED_KEY, type WorkerLike } from './useSemanticModel';
import type { FromWorker, ToWorker } from './protocol';

const index: VisualIndex = {
  version: 1,
  source: 'test',
  entries: [
    { id: 1, name: 'a', color: 'red', shape: 'ball', habitat: null, genus: 'A', text: '', height: 3, weight: 1 },
    { id: 2, name: 'b', color: 'blue', shape: 'fish', habitat: null, genus: 'B', text: '', height: 3, weight: 1 }
  ]
};

/** A worker that answers like the real one: progress, ready, one vector per text. */
class FakeWorker implements WorkerLike {
  static created = 0;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null;
  received: ToWorker[] = [];
  terminated = false;
  constructor() {
    FakeWorker.created++;
  }
  postMessage(message: ToWorker) {
    this.received.push(message);
    const send = (data: FromWorker) => setTimeout(() => this.onmessage?.({ data } as MessageEvent<FromWorker>));
    if (message.type === 'load') {
      send({ type: 'progress', loaded: 5, total: 10 });
      send({ type: 'ready', device: 'wasm', ms: 12 });
    } else send({ type: 'vectors', id: message.id, vectors: message.texts.map(() => [1, 0]), ms: 1 });
  }
  terminate() {
    this.terminated = true;
  }
}

describe('useSemanticModel', () => {
  beforeEach(() => {
    window.localStorage.clear();
    FakeWorker.created = 0;
  });

  test('downloads nothing until install, then embeds the catalogue and the question', async () => {
    const { result } = renderHook(() => useSemanticModel(index, () => new FakeWorker()));
    expect(result.current.state.status).toBe('off');
    expect(FakeWorker.created).toBe(0);

    act(() => result.current.install());
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(window.localStorage.getItem(INSTALLED_KEY)).toBe('installed');
    expect(result.current.vectors.current).toHaveLength(2);
    expect(await result.current.embedQuery('red ball')).toEqual([1, 0]);
  });

  test('loads again on a later visit without asking, and remove forgets it', async () => {
    window.localStorage.setItem(INSTALLED_KEY, 'installed');
    const { result } = renderHook(() => useSemanticModel(index, () => new FakeWorker()));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(FakeWorker.created).toBe(1);

    await act(() => result.current.remove());
    expect(result.current.state.status).toBe('off');
    expect(window.localStorage.getItem(INSTALLED_KEY)).toBeNull();
    expect(await result.current.embedQuery('x')).toBeUndefined();
  });

  test('reports a worker error and keeps word search usable', async () => {
    const failing = (): WorkerLike => ({
      onmessage: null,
      terminate() {},
      postMessage() {
        setTimeout(() => this.onmessage?.({ data: { type: 'error', message: 'offline' } } as MessageEvent<FromWorker>));
      }
    });
    const { result } = renderHook(() => useSemanticModel(index, failing));
    act(() => result.current.install());
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error', message: 'offline' }));
  });
});
