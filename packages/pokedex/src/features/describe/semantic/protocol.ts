/** Messages between the Describe page and the in-browser model worker. */

export const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
/** Approximate download size of the q8 model files, shown before the user opts in. */
export const MODEL_SIZE_MB = 23;
/** Transformers.js keeps the model and its runtime here (Cache Storage). */
export const MODEL_CACHE = 'transformers-cache';
/** The worker chunk and ONNX Runtime wasm, cached by the service worker after opt-in. */
export const MODEL_RUNTIME_CACHE = 'describe-model-runtime';
/** Embeddings of the index, keyed by index source and model. */
export const EMBEDDINGS_CACHE = 'describe-embeddings';

export type Device = 'webgpu' | 'wasm';

export type ToWorker = { type: 'load'; device?: Device } | { type: 'embed'; id: number; texts: string[] };

export type FromWorker =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: Device; ms: number }
  | { type: 'vectors'; id: number; vectors: number[][]; ms: number }
  | { type: 'error'; message: string };
