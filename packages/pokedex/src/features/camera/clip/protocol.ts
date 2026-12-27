/** Messages between the Camera page and the in-browser CLIP worker ("Who is this?"). */

/** Keep in step with scripts/clip-common.mjs, which builds the index with the same model. */
export const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';
/** Weights per backend. q8 on both: one ~89 MB file whichever backend runs it. */
export const CLIP_DTYPE = { webgpu: 'q8', wasm: 'q8' } as const;
/**
 * The whole first download in MB, shown before the user opts in: the vision
 * tower (89.1), ONNX Runtime's WebAssembly (26.9, needed by both backends),
 * the photo index (1.0) and the worker (0.5).
 */
export const CLIP_SIZE_MB = 118;
/** Transformers.js keeps model files here (Cache Storage); shared with the Describe model. */
export const MODEL_CACHE = 'transformers-cache';
/** The worker chunk and the index files, cached by the service worker after opt-in. */
export const CAMERA_RUNTIME_CACHE = 'camera-runtime';

export type Device = 'webgpu' | 'wasm';

export interface ImagePixels {
  /** RGBA, row by row, already on a white background. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface ClipHit {
  speciesId: number;
  /** Cosine similarity of the photo and the species' artwork, -1..1. */
  score: number;
}

export type ToWorker =
  | {
      type: 'load';
      /** Absent: WebGPU when the browser has it, else WebAssembly. */
      device?: Device;
      indexUrl: string;
      /** Where model files come from; absent means huggingface.co. */
      modelHost?: string;
    }
  | { type: 'search'; id: number; image: ImagePixels; k: number };

export type FromWorker =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: Device; ms: number; species: number }
  | { type: 'results'; id: number; hits: ClipHit[]; ms: number }
  | { type: 'error'; message: string; id?: number };
