/**
 * The part of Transformers.js the CLIP worker uses. The package's own .d.ts
 * files are newer than this workspace's TypeScript can parse, so the app
 * type-checks against small hand-written declarations (see
 * src/Types/transformers-shim.d.ts for the Describe worker's part).
 */
export type Dtype = 'fp32' | 'fp16' | 'q8' | 'q4' | 'q4f16';
export type Progress = { status: string; file?: string; loaded?: number; total?: number };

export interface RawImageLike {
  rgb(): RawImageLike;
}

export interface ClipTransformers {
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
    remoteHost: string;
    remotePathTemplate: string;
    backends: { onnx: { wasm?: { wasmPaths?: { mjs?: string; wasm?: string } } } };
  };
  RawImage: new (data: Uint8ClampedArray, width: number, height: number, channels: 1 | 2 | 3 | 4) => RawImageLike;
  AutoProcessor: {
    from_pretrained(
      model: string,
      options?: { progress_callback?: (p: Progress) => void }
    ): Promise<(image: RawImageLike) => Promise<Record<string, unknown>>>;
  };
  CLIPVisionModelWithProjection: {
    from_pretrained(
      model: string,
      options?: { device?: 'webgpu' | 'wasm'; dtype?: Dtype; progress_callback?: (p: Progress) => void }
    ): Promise<(inputs: Record<string, unknown>) => Promise<{ image_embeds: { data: Float32Array } }>>;
  };
}
