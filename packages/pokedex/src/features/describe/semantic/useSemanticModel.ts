import { useCallback, useEffect, useRef, useState } from 'react';
import { describeEntry, type VisualIndex } from '@pokedex/core';
import {
  EMBEDDINGS_CACHE,
  MODEL_CACHE,
  MODEL_ID,
  MODEL_RUNTIME_CACHE,
  type Device,
  type FromWorker,
  type ToWorker
} from './protocol';

export type ModelState =
  | { status: 'off' }
  | { status: 'downloading'; loaded: number; total: number }
  | { status: 'indexing'; done: number; total: number }
  | { status: 'ready'; device: Device; loadMs: number; indexMs: number }
  | { status: 'error'; message: string };

export const INSTALLED_KEY = 'describe-model';
const BATCH = 32;

export interface WorkerLike {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
}

const defaultWorker = (): WorkerLike =>
  new Worker(new URL('./semantic.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

const embeddingsKey = (index: VisualIndex) =>
  `/__describe/embeddings?model=${encodeURIComponent(MODEL_ID)}&source=${encodeURIComponent(index.source)}&n=${index.entries.length}`;

const readCachedVectors = async (index: VisualIndex): Promise<number[][] | undefined> => {
  if (typeof caches === 'undefined') return undefined;
  const hit = await (await caches.open(EMBEDDINGS_CACHE)).match(embeddingsKey(index));
  return hit ? ((await hit.json()) as number[][]) : undefined;
};

const writeCachedVectors = async (index: VisualIndex, vectors: number[][]) => {
  if (typeof caches === 'undefined') return;
  const body = JSON.stringify(vectors.map((v) => v.map((x) => Math.round(x * 1e4) / 1e4)));
  await (await caches.open(EMBEDDINGS_CACHE)).put(embeddingsKey(index), new Response(body));
};

/**
 * The opt-in in-browser model. Nothing is downloaded until install(); after
 * that the choice is remembered, and later visits load the model and the
 * index embeddings from Cache Storage (offline too). remove() deletes both.
 */
const useSemanticModel = (index: VisualIndex | undefined, createWorker: () => WorkerLike = defaultWorker) => {
  const [state, setState] = useState<ModelState>({ status: 'off' });
  const worker = useRef<WorkerLike | undefined>(undefined);
  const vectors = useRef<number[][] | undefined>(undefined);
  const pending = useRef(new Map<number, (message: Extract<FromWorker, { type: 'vectors' }>) => void>());
  const nextId = useRef(1);

  const embed = useCallback(
    (texts: string[]) =>
      new Promise<Extract<FromWorker, { type: 'vectors' }>>((resolve) => {
        const id = nextId.current++;
        pending.current.set(id, resolve);
        worker.current?.postMessage({ type: 'embed', id, texts });
      }),
    []
  );

  const start = useCallback(() => {
    if (!index || worker.current) return;
    const w = createWorker();
    worker.current = w;
    setState({ status: 'downloading', loaded: 0, total: 0 });
    w.onmessage = async (event) => {
      const message = event.data;
      if (message.type === 'progress')
        setState({ status: 'downloading', loaded: message.loaded, total: message.total });
      if (message.type === 'error') setState({ status: 'error', message: message.message });
      if (message.type === 'vectors') {
        pending.current.get(message.id)?.(message);
        pending.current.delete(message.id);
      }
      if (message.type === 'ready') {
        const began = performance.now();
        let all = await readCachedVectors(index);
        if (!all) {
          all = [];
          const texts = index.entries.map(describeEntry);
          for (let i = 0; i < texts.length; i += BATCH) {
            setState({ status: 'indexing', done: i, total: texts.length });
            all.push(...(await embed(texts.slice(i, i + BATCH))).vectors);
          }
          await writeCachedVectors(index, all);
        }
        vectors.current = all;
        setState({
          status: 'ready',
          device: message.device,
          loadMs: message.ms,
          indexMs: Math.round(performance.now() - began)
        });
      }
    };
    w.postMessage({ type: 'load' });
  }, [index, createWorker, embed]);

  const install = useCallback(() => {
    window.localStorage.setItem(INSTALLED_KEY, 'installed');
    start();
  }, [start]);

  const remove = useCallback(async () => {
    window.localStorage.removeItem(INSTALLED_KEY);
    worker.current?.terminate();
    worker.current = undefined;
    vectors.current = undefined;
    if (typeof caches !== 'undefined')
      await Promise.all([MODEL_CACHE, MODEL_RUNTIME_CACHE, EMBEDDINGS_CACHE].map((name) => caches.delete(name)));
    setState({ status: 'off' });
  }, []);

  // Installed earlier: load from the cache without asking again.
  useEffect(() => {
    if (index && window.localStorage.getItem(INSTALLED_KEY) === 'installed') start();
  }, [index, start]);

  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = undefined;
    },
    []
  );

  /** The question's embedding, or undefined while the model is not ready. */
  const embedQuery = useCallback(
    async (question: string) => (vectors.current ? (await embed([question])).vectors[0] : undefined),
    [embed]
  );

  return { state, install, remove, embedQuery, vectors };
};

export default useSemanticModel;
