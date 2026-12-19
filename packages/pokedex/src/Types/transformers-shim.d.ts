/**
 * Type-check shim for @huggingface/transformers: its bundled .d.ts files use
 * syntax newer than this package's TypeScript can parse. Only what the
 * Describe worker uses is declared; Vite bundles the real package.
 * Wired in tsconfig "paths" for type-checking only.
 */
export interface Tensor {
  tolist(): unknown;
}
export type FeatureExtractionPipeline = (
  texts: string | string[],
  options?: { pooling?: 'mean' | 'cls' | 'none'; normalize?: boolean }
) => Promise<Tensor>;
export declare function pipeline(
  task: 'feature-extraction',
  model: string,
  options?: {
    dtype?: 'fp32' | 'fp16' | 'q8' | 'q4';
    device?: 'webgpu' | 'wasm';
    progress_callback?: (progress: { status: string; file?: string; loaded?: number; total?: number }) => void;
  }
): Promise<FeatureExtractionPipeline>;
export declare const env: { allowLocalModels: boolean; useBrowserCache: boolean };
