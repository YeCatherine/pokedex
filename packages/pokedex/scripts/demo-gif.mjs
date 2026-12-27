#!/usr/bin/env node
/**
 * Turns the recorded tour (test-results/demo/.../video.webm) into
 * docs/demo/pokedex-tour.gif (README) and docs/demo/pokedex-tour.mp4
 * (smaller, full quality). Needs ffmpeg on PATH.
 *
 *   node scripts/demo-gif.mjs [--live] [--width 960] [--fps 10]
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
const live = process.argv.includes('--live');
const RESULTS = path.resolve(here, '../test-results', live ? 'demo-live' : 'demo');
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
  console.error(`No tour video found under ${RESULTS}. Run pnpm demo:record${live ? ':live' : ''} first.`);
  process.exit(1);
}
const input = () => {
  if (!live) return ['-i', videos.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]];
  const clips = videos.map((file) => path.basename(file)).sort();
  if (clips.join() !== '1.webm,2.webm,3.webm,4.webm,5.webm,6.webm') throw new Error('Incomplete live tour');
  const list = path.join(path.dirname(videos[0]), 'clips.txt');
  fs.writeFileSync(list, clips.map((clip) => 'file ' + clip).join('\n'));
  return ['-f', 'concat', '-i', list];
};
const source = input();
fs.mkdirSync(OUT, { recursive: true });

const gif = path.join(OUT, 'pokedex-tour.gif');
const mp4 = path.join(OUT, 'pokedex-tour.mp4');
const ffmpeg = (args) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
ffmpeg([
  ...source,
  '-vf',
  `fps=${FPS},scale=${WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
  gif
]);
ffmpeg([
  ...source,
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
