/// <reference lib="webworker" />
/**
 * The in-browser model: sentence embeddings with Transformers.js (ONNX
 * Runtime Web) off the main thread. The model and its runtime are cached by
 * Transformers.js in Cache Storage, so after the first download it loads
 * offline.
 */
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { MODEL_ID, type Device, type FromWorker, type ToWorker } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false;
env.useBrowserCache = true;

let extractor: FeatureExtractionPipeline | undefined;
const post = (message: FromWorker) => self.postMessage(message);

const load = async (wanted?: Device) => {
  const started = performance.now();
  const files = new Map<string, { loaded: number; total: number }>();
  // WebAssembly with the q8 weights by default: the ~23 MB download the opt-in
  // card promises. WebGPU only when asked for (it needs the larger fp32 files).
  const device: Device = wanted ?? 'wasm';
  const options = {
    dtype: device === 'webgpu' ? ('fp32' as const) : ('q8' as const),
    device,
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === 'progress' && p.file && p.total) {
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let loaded = 0;
        let total = 0;
        files.forEach((f) => {
          loaded += f.loaded;
          total += f.total;
        });
        post({ type: 'progress', loaded, total });
      }
    }
  };
  try {
    extractor = (await pipeline('feature-extraction', MODEL_ID, options)) as FeatureExtractionPipeline;
    post({ type: 'ready', device, ms: Math.round(performance.now() - started) });
  } catch (error) {
    if (device === 'webgpu') return load('wasm');
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};

self.onmessage = async (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === 'load') return load(message.device);
  if (message.type === 'embed') {
    if (!extractor) return post({ type: 'error', message: 'model not loaded' });
    const started = performance.now();
    const output = await extractor(message.texts, { pooling: 'mean', normalize: true });
    post({
      type: 'vectors',
      id: message.id,
      vectors: output.tolist() as number[][],
      ms: performance.now() - started
    });
  }
};
