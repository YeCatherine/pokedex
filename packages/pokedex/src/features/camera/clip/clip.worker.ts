/// <reference lib="webworker" />
/**
 * "Who is this?": CLIP image embeddings with Transformers.js (ONNX Runtime
 * Web) off the main thread, WebGPU first and WebAssembly when WebGPU is
 * missing or fails. The photo's embedding is compared with the shipped
 * index of official artwork (one row per species). Transformers.js keeps the
 * model in Cache Storage, so after the first download it loads offline.
 */
import * as transformers from '@huggingface/transformers';
import type { ClipTransformers } from './transformers-types';
import { CLIP_DTYPE, CLIP_MODEL, type Device, type FromWorker, type ToWorker } from './protocol';
import { normalize, toIndex, topK, type ClipIndex, type ClipIndexMeta } from './rank';

declare const self: DedicatedWorkerGlobalScope;

// The app's type shim for Transformers.js declares only what the Describe
// worker uses; this worker's part of the API is typed in transformers-types.ts.
const { AutoProcessor, CLIPVisionModelWithProjection, RawImage, env } = transformers as unknown as ClipTransformers;

env.allowLocalModels = false;
env.useBrowserCache = true;
// Transformers.js points ONNX Runtime at a CDN. The build already holds the
// same files (Vite bundles them with the runtime), so use those: nothing but
// the model comes from another site, and the service worker keeps the runtime
// for offline use. Safari before 26 needs a variant that is not bundled and
// keeps the CDN.
const runtime = env.backends.onnx.wasm;
if (runtime?.wasmPaths?.wasm?.includes('.asyncify.')) runtime.wasmPaths = undefined;

let processor: Awaited<ReturnType<ClipTransformers['AutoProcessor']['from_pretrained']>> | undefined;
let model: Awaited<ReturnType<ClipTransformers['CLIPVisionModelWithProjection']['from_pretrained']>> | undefined;
let index: ClipIndex | undefined;
const post = (message: FromWorker) => self.postMessage(message);

/** The index metadata first: it names the version of the vectors file to fetch. */
const loadIndex = async (url: string): Promise<ClipIndex> => {
  const meta = await fetch(url.replace(/\.bin$/, '.json')).then((r) => {
    if (!r.ok) throw new Error(`clip index: ${r.status}`);
    return r.json() as Promise<ClipIndexMeta>;
  });
  const bin = await fetch(meta.sha ? `${url}?v=${meta.sha}` : url).then((r) => {
    if (!r.ok) throw new Error(`clip index: ${r.status}`);
    return r.arrayBuffer();
  });
  return toIndex(meta, bin);
};

const hasWebGpu = async () => {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return Boolean(await gpu.requestAdapter());
  } catch {
    return false;
  }
};

const load = async (message: Extract<ToWorker, { type: 'load' }>, forced?: Device): Promise<void> => {
  const started = performance.now();
  if (message.modelHost) {
    env.remoteHost = message.modelHost;
    env.remotePathTemplate = '{model}/';
  }
  const device: Device = forced ?? message.device ?? ((await hasWebGpu()) ? 'webgpu' : 'wasm');
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status !== 'progress' || !p.file || !p.total) return;
    files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
    let loaded = 0;
    let total = 0;
    files.forEach((f) => {
      loaded += f.loaded;
      total += f.total;
    });
    post({ type: 'progress', loaded, total });
  };
  try {
    const [p, m, i] = await Promise.all([
      processor ?? AutoProcessor.from_pretrained(CLIP_MODEL, { progress_callback }),
      CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL, {
        device,
        dtype: CLIP_DTYPE[device],
        progress_callback
      }),
      index ?? loadIndex(message.indexUrl)
    ]);
    [processor, model, index] = [p, m, i];
    post({ type: 'ready', device, ms: Math.round(performance.now() - started), species: i.meta.ids.length });
  } catch (error) {
    if (device === 'webgpu' && !message.device) return load(message, 'wasm');
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};

const search = async ({ id, image, k }: Extract<ToWorker, { type: 'search' }>) => {
  if (!processor || !model || !index) return post({ type: 'error', id, message: 'model not loaded' });
  const started = performance.now();
  try {
    const raw = new RawImage(image.data, image.width, image.height, 4).rgb();
    const inputs = await processor(raw);
    const { image_embeds } = await model(inputs);
    const hits = topK(index, normalize(image_embeds.data), k);
    post({ type: 'results', id, hits, ms: Math.round(performance.now() - started) });
  } catch (error) {
    post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) });
  }
};

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type === 'load') void load(message);
  if (message.type === 'search') void search(message);
};
