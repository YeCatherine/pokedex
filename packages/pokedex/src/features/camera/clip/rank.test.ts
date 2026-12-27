import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeFloat16, halfToFloat, normalize, toIndex, topK, type ClipIndexMeta } from './rank';

const meta = (ids: number[], dim: number): ClipIndexMeta => ({
  version: 1,
  model: 'test',
  dtype: 'q8',
  dim,
  encoding: 'float16-le',
  source: 'test',
  ids
});

/** float16 bytes for numbers that are exact in half precision. */
const half = (values: number[]): ArrayBuffer => {
  const bits: Record<number, number> = { 0: 0x0000, 1: 0x3c00, [-1]: 0xbc00, 0.5: 0x3800, 2: 0x4000 };
  const view = new DataView(new ArrayBuffer(values.length * 2));
  values.forEach((v, i) => view.setUint16(i * 2, bits[v], true));
  return view.buffer;
};

describe('float16', () => {
  test('decodes normal, zero, negative, subnormal and special values', () => {
    expect(halfToFloat(0x3c00)).toBe(1);
    expect(halfToFloat(0xc000)).toBe(-2);
    expect(halfToFloat(0x3555)).toBeCloseTo(0.333, 3);
    expect(halfToFloat(0x0000)).toBe(0);
    expect(halfToFloat(0x0001)).toBeCloseTo(5.96e-8, 10);
    expect(halfToFloat(0x7c00)).toBe(Infinity);
    expect(halfToFloat(0xfc00)).toBe(-Infinity);
    expect(halfToFloat(0x7e00)).toBeNaN();
  });

  test('reads little-endian rows', () => {
    expect(Array.from(decodeFloat16(half([1, 0.5, -1, 2])))).toEqual([1, 0.5, -1, 2]);
  });
});

describe('toIndex', () => {
  test('accepts matching metadata and vectors', () => {
    const index = toIndex(meta([1, 2], 2), half([1, 0, 0, 1]));
    expect(index.vectors).toHaveLength(4);
  });

  test('rejects a stale pair of files and unknown formats', () => {
    expect(() => toIndex(meta([1, 2, 3], 2), half([1, 0, 0, 1]))).toThrow(/4 numbers for 3 x 2/);
    expect(() => toIndex({ ...meta([1], 2), version: 2 as 1 }, half([1, 0]))).toThrow(/unknown format/);
  });
});

describe('topK', () => {
  const index = toIndex(meta([25, 4, 7], 2), half([1, 0, 0, 1, -1, 0]));

  test('ranks species by cosine similarity, best first', () => {
    const hits = topK(index, normalize([0.9, 0.1]), 2);
    expect(hits.map((h) => h.speciesId)).toEqual([25, 4]);
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  test('returns everything when k exceeds the index', () => {
    expect(topK(index, normalize([0, 1]), 10).map((h) => h.speciesId)).toEqual([4, 25, 7]);
  });

  test('rejects a query from another model size', () => {
    expect(() => topK(index, [1, 0, 0], 1)).toThrow(/query has 3 numbers, index 2/);
  });
});

describe('normalize', () => {
  test('scales to unit length and leaves a zero vector alone', () => {
    expect(Array.from(normalize([3, 4]))).toEqual([0.6, 0.8].map((x) => Math.fround(x)));
    expect(Array.from(normalize([0, 0]))).toEqual([0, 0]);
  });
});

describe('the shipped index (public/clip-index.*)', () => {
  test('has one unit-length 512-number row per species', () => {
    const dir = resolve(__dirname, '../../../../public');
    const shipped = JSON.parse(readFileSync(resolve(dir, 'clip-index.json'), 'utf8')) as ClipIndexMeta;
    const bin = readFileSync(resolve(dir, 'clip-index.bin'));
    const index = toIndex(shipped, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
    expect(shipped.model).toBe('Xenova/clip-vit-base-patch32');
    expect(shipped.dim).toBe(512);
    expect(shipped.ids).toHaveLength(1025);
    for (const row of [0, 24, 1024]) {
      const v = index.vectors.subarray(row * 512, row * 512 + 512);
      const length = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      expect(length).toBeCloseTo(1, 2);
    }
    // Each artwork is its own nearest neighbour.
    const pikachu = index.vectors.slice(24 * 512, 25 * 512);
    expect(topK(index, pikachu, 1)[0].speciesId).toBe(25);
  });
});
