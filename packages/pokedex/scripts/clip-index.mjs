#!/usr/bin/env node
/**
 * Builds the reference index for "Who is this?" photo search: one CLIP
 * image embedding per species, from PokeAPI's official artwork.
 *
 *   node scripts/clip-index.mjs [--count 1025] [--cache <dir>]
 *
 * Writes public/clip-index.bin (float16, little-endian, one L2-normalised
 * 512-number row per species, in the order of `ids`) and
 * public/clip-index.json (model, dtype, dimension, ids). Both ship with the
 * app (about 1 MB); the artwork itself stays in the cache outside the repo.
 *
 * Uses the same model and weights as the browser (Transformers.js, q8), on
 * ONNX Runtime for Node. Each image is flattened onto white first, as the
 * app does with photos and transparent sprites.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage, env } from '@huggingface/transformers';
import { CLIP_DTYPE, CLIP_MODEL, SETS, arg, cacheDir, cached, l2normalize, pool } from './clip-common.mjs';

const COUNT = Number(arg('count', '1025'));
const OUT_DIR = path.resolve(arg('out', 'public'));
const cache = cacheDir();
env.cacheDir = path.join(cache, 'models');

/** An image file as Transformers.js wants it: RGB on a white background. */
export async function whiteRgb(file) {
  const { data, info } = await sharp(file)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return new RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
}

export async function loadVision() {
  const processor = await AutoProcessor.from_pretrained(CLIP_MODEL);
  const model = await CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL, { dtype: CLIP_DTYPE });
  return async (file) => {
    const inputs = await processor(await whiteRgb(file));
    const { image_embeds } = await model(inputs);
    return l2normalize(image_embeds.data);
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (isMain) {
  const ids = Array.from({ length: COUNT }, (_, i) => i + 1);
  const artDir = path.join(cache, 'sprites');
  process.stderr.write(`downloading ${ids.length} artworks into ${artDir}\n`);
  const files = await pool(ids, 4, (id) => cached(SETS.artwork(id), artDir));
  const embed = await loadVision();
  const rows = [];
  const kept = [];
  let dim = 0;
  for (const [i, id] of ids.entries()) {
    if (!files[i]) {
      process.stderr.write(`no artwork for ${id}, skipped\n`);
      continue;
    }
    const v = await embed(files[i]);
    dim = v.length;
    rows.push(v);
    kept.push(id);
    if (kept.length % 100 === 0) process.stderr.write(`${kept.length}/${ids.length}\n`);
  }
  const half = new Float16Array(rows.length * dim);
  rows.forEach((v, r) => half.set(v, r * dim));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const bytes = Buffer.from(half.buffer);
  fs.writeFileSync(path.join(OUT_DIR, 'clip-index.bin'), bytes);
  const meta = {
    version: 1,
    model: CLIP_MODEL,
    dtype: CLIP_DTYPE,
    dim,
    encoding: 'float16-le',
    // The app fetches clip-index.bin?v=<sha>, so a rebuilt index never comes from a stale cache.
    sha: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    source: `PokeAPI official artwork ${new Date().toISOString().slice(0, 10)}`,
    ids: kept
  };
  fs.writeFileSync(path.join(OUT_DIR, 'clip-index.json'), JSON.stringify(meta) + '\n');
  console.log(`wrote ${kept.length} x ${dim} float16 (${half.byteLength} bytes) to ${OUT_DIR}/clip-index.bin`);
}
