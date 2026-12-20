#!/usr/bin/env node
/**
 * Turns the recorded tour (test-results/demo/.../video.webm) into
 * docs/demo/pokedex-tour.gif (README) and docs/demo/pokedex-tour.mp4
 * (smaller, full quality). Needs ffmpeg on PATH.
 *
 *   node scripts/demo-gif.mjs [--width 960] [--fps 10]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const WIDTH = Number(arg('width', '960'));
const FPS = Number(arg('fps', '10'));
const RESULTS = path.resolve(here, '../test-results/demo');
const OUT = path.resolve(here, '../../../docs/demo');

const videos = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.webm') && full.includes('demo-desktop')) videos.push(full);
  }
};
if (fs.existsSync(RESULTS)) walk(RESULTS);
if (!videos.length) {
  console.error('No tour video found under test-results/demo; run playwright -c playwright.demo.config.ts first.');
  process.exit(1);
}
const video = videos.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
fs.mkdirSync(OUT, { recursive: true });

const gif = path.join(OUT, 'pokedex-tour.gif');
const mp4 = path.join(OUT, 'pokedex-tour.mp4');
const ffmpeg = (args) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
ffmpeg([
  '-i',
  video,
  '-vf',
  `fps=${FPS},scale=${WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
  gif
]);
ffmpeg([
  '-i',
  video,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '28',
  '-preset',
  'slow',
  '-movflags',
  '+faststart',
  '-an',
  mp4
]);
const size = (f) => (fs.statSync(f).size / 1024 / 1024).toFixed(1) + ' MiB';
console.log(`${path.relative(process.cwd(), gif)} ${size(gif)}, ${path.relative(process.cwd(), mp4)} ${size(mp4)}`);
