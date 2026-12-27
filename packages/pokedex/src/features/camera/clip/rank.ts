/**
 * The photo-search index: one L2-normalised CLIP image embedding per
 * species, shipped as float16 (public/clip-index.bin, made by
 * scripts/clip-index.mjs) with its metadata (public/clip-index.json).
 */
import type { ClipHit } from './protocol';

export interface ClipIndexMeta {
  version: 1;
  model: string;
  dtype: string;
  dim: number;
  encoding: 'float16-le';
  /** First 16 hex digits of the vectors file's SHA-256: its cache version. */
  sha?: string;
  source: string;
  /** Species number of each row, in order. */
  ids: number[];
}

export interface ClipIndex {
  meta: ClipIndexMeta;
  /** ids.length rows of dim numbers. */
  vectors: Float32Array;
}

/** One IEEE 754 half-precision number (its 16 bits) as a JavaScript number. */
export const halfToFloat = (h: number): number => {
  const sign = h & 0x8000 ? -1 : 1;
  const exponent = (h >> 10) & 0x1f;
  const fraction = h & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 0x1f) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
};

/** Little-endian float16 bytes to float32 numbers. */
export const decodeFloat16 = (buffer: ArrayBuffer): Float32Array => {
  const view = new DataView(buffer);
  const out = new Float32Array(buffer.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = halfToFloat(view.getUint16(i * 2, true));
  return out;
};

/** Checks the metadata and the vector count agree, so a stale pair of files fails loudly. */
export const toIndex = (meta: ClipIndexMeta, buffer: ArrayBuffer): ClipIndex => {
  if (meta?.version !== 1 || meta.encoding !== 'float16-le' || !Array.isArray(meta.ids) || !(meta.dim > 0)) {
    throw new Error('clip index: unknown format');
  }
  const vectors = decodeFloat16(buffer);
  if (vectors.length !== meta.ids.length * meta.dim) {
    throw new Error(`clip index: ${vectors.length} numbers for ${meta.ids.length} x ${meta.dim}`);
  }
  return { meta, vectors };
};

export const normalize = (v: ArrayLike<number>): Float32Array => {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const n = Math.sqrt(sum) || 1;
  return Float32Array.from(v, (x) => x / n);
};

/** The k species whose artwork is closest to the (normalised) query embedding, best first. */
export const topK = (index: ClipIndex, query: ArrayLike<number>, k: number): ClipHit[] => {
  const { dim, ids } = index.meta;
  if (query.length !== dim) throw new Error(`clip index: query has ${query.length} numbers, index ${dim}`);
  const hits: ClipHit[] = [];
  for (let row = 0; row < ids.length; row++) {
    let dot = 0;
    const offset = row * dim;
    for (let j = 0; j < dim; j++) dot += index.vectors[offset + j] * query[j];
    if (hits.length < k || dot > hits[hits.length - 1].score) {
      hits.push({ speciesId: ids[row], score: dot });
      hits.sort((a, b) => b.score - a.score);
      if (hits.length > k) hits.pop();
    }
  }
  return hits;
};
