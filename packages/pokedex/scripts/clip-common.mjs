/**
 * Helpers shared by the CLIP index builder (clip-index.mjs) and its
 * evaluation (clip-eval.mjs): the model id, cached downloads of PokeAPI's
 * public sprite set, float16 packing and Wilson intervals.
 *
 * Downloads go to a cache outside the repository (default
 * ~/.cache/pokedex-vision, or VISION_CACHE, or --cache <dir>); images are never committed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The CLIP checkpoint, as Transformers.js names it. Keep in step with src/features/camera/clip/protocol.ts. */
export const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';
/** The weights both the index and the browser use by default (q8, ~89 MB vision tower). */
export const CLIP_DTYPE = 'q8';

export const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

/** The three image sets: the index is built from `artwork`; the evaluation queries are the other two. */
export const SETS = {
  artwork: (id) => `${SPRITES}/other/official-artwork/${id}.png`,
  sprite: (id) => `${SPRITES}/${id}.png`,
  home: (id) => `${SPRITES}/other/home/${id}.png`
};

export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

export const cacheDir = () =>
  path.resolve(arg('cache', process.env.VISION_CACHE || path.join(os.homedir(), '.cache', 'pokedex-vision')));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The file for `url`, downloaded once into the cache; null when the server has none (404). */
export async function cached(url, dir, tries = 8) {
  const file = path.join(dir, new URL(url).pathname.replace(/^\/+/, '').replace(/\//g, '_'));
  if (fs.existsSync(file)) return file;
  if (fs.existsSync(`${file}.404`)) return null;
  fs.mkdirSync(dir, { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) {
        fs.writeFileSync(`${file}.404`, '');
        return null;
      }
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      fs.writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
      fs.renameSync(`${file}.part`, file);
      return file;
    } catch (error) {
      if (attempt >= tries) throw error;
      await sleep(Math.min(30000, 500 * 2 ** attempt));
    }
  }
}

/** Runs `work` over `items`, `concurrency` at a time, in order of the results. */
export async function pool(items, concurrency, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i], i);
      }
    })
  );
  return out;
}

export const l2normalize = (v) => {
  let sum = 0;
  for (const x of v) sum += x * x;
  const n = Math.sqrt(sum) || 1;
  return Float32Array.from(v, (x) => x / n);
};

/** 95% Wilson score interval for k successes out of n, as fractions. */
export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** The p-th percentile by nearest rank; NaN when there are no values. */
export const percentile = (xs, p) =>
  xs.length ? [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)] : NaN;
