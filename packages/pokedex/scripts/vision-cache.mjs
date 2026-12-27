#!/usr/bin/env node
/**
 * Fills the cache the Camera page's browser tests and evaluations run from,
 * so they need no network themselves:
 *
 *   node scripts/vision-cache.mjs [--cache <dir>]
 *
 *   models/    the CLIP vision model and its config, from huggingface.co (89 MB)
 *   tessdata/  Tesseract language data for the eight app languages, from jsdelivr (14 MB)
 *   sprites/   the pictures the browser tests use, from PokeAPI's public sprite set
 *
 * The evaluations fetch the rest of the sprite set themselves (clip-eval.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';
import { CLIP_MODEL, SETS, cacheDir, cached } from './clip-common.mjs';

const LANGUAGE_DATA = ['eng', 'deu', 'fra', 'spa', 'ita', 'jpn', 'kor', 'chi_sim'];
/** Pictures of the species e2e/camera looks up: queries, and the artwork of their result cards. */
const TEST_SPECIES = [4, 25];

const cache = cacheDir();

/** Downloads `url` to `<cache>/<file>` unless it is there. */
const fetchTo = async (url, file) => {
  const target = path.join(cache, file);
  if (fs.existsSync(target)) return;
  const got = await cached(url, path.join(cache, 'downloads'));
  if (!got) throw new Error(`${url}: not found`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(got, target);
  console.log(`${file}  ${(fs.statSync(target).size / 1e6).toFixed(1)} MB`);
};

for (const file of ['config.json', 'preprocessor_config.json', 'onnx/vision_model_quantized.onnx']) {
  await fetchTo(`https://huggingface.co/${CLIP_MODEL}/resolve/main/${file}`, `models/${CLIP_MODEL}/${file}`);
}
for (const code of LANGUAGE_DATA) {
  const file = `${code}.traineddata.gz`;
  await fetchTo(
    `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${code}@1.0.0/4.0.0_best_int/${file}`,
    `tessdata/${file}`
  );
}
for (const id of TEST_SPECIES) {
  for (const set of Object.values(SETS)) await cached(set(id), path.join(cache, 'sprites'));
}
console.log(`ready: ${cache}`);
