import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CLIP_MODEL,
  MODEL_CACHE,
  type ClipHit,
  type Device,
  type FromWorker,
  type ImagePixels,
  type ToWorker
} from './protocol';
import { forgetCameraFiles } from '../cachePolicy';
import { whenOfflineReady } from '../whenOfflineReady';

export type ClipState =
  | { status: 'off' }
  | { status: 'downloading'; loaded: number; total: number }
  | { status: 'ready'; device: Device; loadMs: number; species: number }
  | { status: 'error'; message: string };

export const INSTALLED_KEY = 'camera-clip-model';

export interface WorkerLike {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
}

const defaultWorker = (): WorkerLike =>
  new Worker(new URL('./clip.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

/**
 * Removes this model's files, leaving the Describe model alone: its weights
 * share the Transformers.js cache, and ONNX Runtime itself may serve both.
 */
const forgetModelFiles = async () => {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(MODEL_CACHE);
  const keys = await cache.keys();
  await Promise.all(keys.filter((r) => r.url.includes(CLIP_MODEL)).map((r) => cache.delete(r)));
  await forgetCameraFiles('clip');
};

interface Options {
  /** public/clip-index.bin of this build. */
  indexUrl: string;
  /** Where model files come from (tests and offline fixtures); absent means huggingface.co. */
  modelHost?: string;
  createWorker?: () => WorkerLike;
}

type Pending = { resolve: (r: { hits: ClipHit[]; ms: number }) => void; reject: (e: Error) => void };

/**
 * The opt-in CLIP model for "Who is this?". Nothing downloads until
 * install(); the choice is remembered, so later visits load from Cache
 * Storage (offline too). remove() deletes the model files and the index.
 */
const useClipModel = ({ indexUrl, modelHost, createWorker = defaultWorker }: Options) => {
  const [state, setState] = useState<ClipState>({ status: 'off' });
  const worker = useRef<WorkerLike | undefined>(undefined);
  const ready = useRef(false);
  const pending = useRef(new Map<number, Pending>());
  const nextId = useRef(1);

  const cancelStart = useRef<(() => void) | undefined>(undefined);

  const load = useCallback(() => {
    if (worker.current) return;
    const w = createWorker();
    worker.current = w;
    w.onmessage = (event) => {
      const message = event.data;
      if (message.type === 'progress')
        setState({ status: 'downloading', loaded: message.loaded, total: message.total });
      if (message.type === 'ready') {
        ready.current = true;
        setState({ status: 'ready', device: message.device, loadMs: message.ms, species: message.species });
      }
      if (message.type === 'results') {
        pending.current.get(message.id)?.resolve({ hits: message.hits, ms: message.ms });
        pending.current.delete(message.id);
      }
      if (message.type === 'error') {
        if (message.id !== undefined) {
          pending.current.get(message.id)?.reject(new Error(message.message));
          pending.current.delete(message.id);
        } else setState({ status: 'error', message: message.message });
      }
    };
    w.postMessage({ type: 'load', indexUrl, ...(modelHost && { modelHost }) });
  }, [createWorker, indexUrl, modelHost]);

  const start = useCallback(() => {
    if (worker.current) return;
    setState({ status: 'downloading', loaded: 0, total: 0 });
    cancelStart.current?.();
    cancelStart.current = whenOfflineReady(load);
  }, [load]);

  const install = useCallback(() => {
    window.localStorage.setItem(INSTALLED_KEY, 'installed');
    start();
  }, [start]);

  const remove = useCallback(async () => {
    window.localStorage.removeItem(INSTALLED_KEY);
    cancelStart.current?.();
    worker.current?.terminate();
    worker.current = undefined;
    ready.current = false;
    pending.current.forEach((p) => p.reject(new Error('model removed')));
    pending.current.clear();
    await forgetModelFiles();
    setState({ status: 'off' });
  }, []);

  useEffect(() => {
    if (window.localStorage.getItem(INSTALLED_KEY) === 'installed') start();
  }, [start]);

  useEffect(
    () => () => {
      cancelStart.current?.();
      worker.current?.terminate();
      worker.current = undefined;
    },
    []
  );

  /** The k closest species to the photo, best first. */
  const search = useCallback((image: ImagePixels, k: number) => {
    if (!ready.current || !worker.current) return Promise.reject(new Error('model not ready'));
    const id = nextId.current++;
    return new Promise<{ hits: ClipHit[]; ms: number }>((resolve, reject) => {
      pending.current.set(id, { resolve, reject });
      worker.current?.postMessage({ type: 'search', id, image, k });
    });
  }, []);

  return { state, install, remove, search };
};

export default useClipModel;
