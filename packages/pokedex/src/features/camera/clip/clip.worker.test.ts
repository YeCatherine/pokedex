import type { FromWorker, ToWorker } from './protocol';

const cdn = 'https://cdn.example/ort-wasm-simd-threaded.asyncify';
const transformers = vi.hoisted(() => ({
  env: {} as Record<string, unknown> & {
    backends?: { onnx: { wasm: { wasmPaths?: { mjs: string; wasm: string } } } };
    remoteHost?: string;
  },
  AutoProcessor: { from_pretrained: vi.fn() },
  CLIPVisionModelWithProjection: { from_pretrained: vi.fn() },
  RawImage: class {
    rgb() {
      return this;
    }
  }
}));
vi.mock('@huggingface/transformers', () => transformers);

/** Two species, two numbers each: (1, 0) for 25 and (0, 1) for 4, as float16. */
const index = new Uint16Array([0x3c00, 0, 0, 0x3c00]).buffer;
const meta = {
  version: 1,
  model: 'm',
  dtype: 'q8',
  dim: 2,
  encoding: 'float16-le',
  sha: 'abc',
  source: 's',
  ids: [25, 4]
};

let sent: FromWorker[];
const ask = (message: ToWorker) => self.onmessage?.({ data: message } as MessageEvent);
const answer = (type: FromWorker['type']) =>
  vi.waitFor(() => {
    const found = sent.find((m) => m.type === type);
    if (!found) throw new Error(`no ${type} yet: ${JSON.stringify(sent)}`);
    return found;
  });
const image = { data: new Uint8ClampedArray(4), width: 1, height: 1 };
const gpu = (requestAdapter: () => Promise<unknown>) =>
  Object.defineProperty(navigator, 'gpu', { value: { requestAdapter }, configurable: true });

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  sent = [];
  transformers.env.backends = { onnx: { wasm: { wasmPaths: { mjs: `${cdn}.mjs`, wasm: `${cdn}.wasm` } } } };
  transformers.AutoProcessor.from_pretrained.mockResolvedValue(async () => ({}));
  transformers.CLIPVisionModelWithProjection.from_pretrained.mockResolvedValue(async () => ({
    image_embeds: { data: Float32Array.from([0.2, 2]) }
  }));
  vi.stubGlobal('postMessage', (m: FromWorker) => sent.push(m));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url.includes('.json') ? new Response(JSON.stringify(meta)) : new Response(index)))
  );
  await import('./clip.worker');
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'gpu');
});

const devices = () =>
  transformers.CLIPVisionModelWithProjection.from_pretrained.mock.calls.map(([, options]) => options.device);

test('takes ONNX Runtime from the build, not from a CDN', () => {
  expect(transformers.env.backends?.onnx.wasm.wasmPaths).toBeUndefined();
});

test('without WebGPU it runs on WebAssembly, fetches the index by version and ranks a photo', async () => {
  ask({ type: 'load', indexUrl: '/clip-index.bin', modelHost: 'http://models.test/' });
  expect(await answer('ready')).toMatchObject({ device: 'wasm', species: 2 });
  expect(transformers.env.remoteHost).toBe('http://models.test/');
  expect(fetch).toHaveBeenCalledWith('/clip-index.bin?v=abc');

  ask({ type: 'search', id: 7, image, k: 2 });
  const results = await answer('results');
  expect(results).toMatchObject({ id: 7, hits: [{ speciesId: 4 }, { speciesId: 25 }] });
});

test('uses WebGPU when there is an adapter', async () => {
  gpu(async () => ({}));
  ask({ type: 'load', indexUrl: '/clip-index.bin' });
  expect(await answer('ready')).toMatchObject({ device: 'webgpu' });
});

test('falls back to WebAssembly when the model does not start on WebGPU', async () => {
  gpu(async () => ({}));
  transformers.CLIPVisionModelWithProjection.from_pretrained.mockRejectedValueOnce(new Error('no shader'));
  ask({ type: 'load', indexUrl: '/clip-index.bin' });
  expect(await answer('ready')).toMatchObject({ device: 'wasm' });
  expect(devices()).toEqual(['webgpu', 'wasm']);
});

test('an adapter request that fails counts as no WebGPU', async () => {
  gpu(async () => Promise.reject(new Error('blocked')));
  ask({ type: 'load', indexUrl: '/clip-index.bin' });
  expect(await answer('ready')).toMatchObject({ device: 'wasm' });
});

test('adds up the download of every file', async () => {
  transformers.AutoProcessor.from_pretrained.mockImplementation(async (_model, { progress_callback }) => {
    progress_callback({ status: 'progress', file: 'a', loaded: 1, total: 4 });
    progress_callback({ status: 'progress', file: 'b', loaded: 2, total: 6 });
    progress_callback({ status: 'done', file: 'a' });
    return async () => ({});
  });
  ask({ type: 'load', indexUrl: '/clip-index.bin' });
  await answer('ready');
  expect(sent.filter((m) => m.type === 'progress')).toEqual([
    { type: 'progress', loaded: 1, total: 4 },
    { type: 'progress', loaded: 3, total: 10 }
  ]);
});

test('reports a missing index, a search before loading and a photo the model rejects', async () => {
  ask({ type: 'search', id: 1, image, k: 2 });
  expect(await answer('error')).toEqual({ type: 'error', id: 1, message: 'model not loaded' });

  sent = [];
  vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 404 }));
  ask({ type: 'load', indexUrl: '/clip-index.bin' });
  expect(await answer('error')).toEqual({ type: 'error', message: 'clip index: 404' });

  sent = [];
  transformers.CLIPVisionModelWithProjection.from_pretrained.mockResolvedValue(async () => {
    throw new Error('bad pixels');
  });
  ask({ type: 'load', indexUrl: '/clip-index.bin' });
  await answer('ready');
  ask({ type: 'search', id: 2, image, k: 2 });
  expect(await answer('error')).toEqual({ type: 'error', id: 2, message: 'bad pixels' });
});
