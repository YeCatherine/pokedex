/**
 * What the Camera page's browser evaluations share: the built app on a local
 * server (e2e/camera/server.mjs), and a line that names this machine and its
 * load, so every latency number says where it came from.
 */
import { spawn, execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../e2e/camera/server.mjs');

/** Serves `build` on `port`; resolves with its address and a way to stop it. */
export const serveCameraApp = async ({ build, port, cache }) => {
  const child = spawn(process.execPath, [server], {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, PORT: String(port), BUILD_DIR: build, VISION_CACHE: cache }
  });
  const url = `http://127.0.0.1:${port}/pokedex/`;
  for (let i = 0; ; i++) {
    if (child.exitCode !== null) throw new Error(`the camera server stopped (exit ${child.exitCode})`);
    const up = await fetch(url).then(
      (r) => r.ok,
      () => false
    );
    if (up) return { url, stop: () => child.kill() };
    if (i > 120) {
      child.kill();
      throw new Error('the camera server did not start');
    }
    await new Promise((r) => setTimeout(r, 250));
  }
};

/** Counts the bytes of every response body the page and its workers get, by file. */
export const countDownloads = (context) => {
  const files = new Map();
  context.on('response', (response) => {
    const bytes = Number(response.headers()['content-length'] || 0);
    if (response.status() === 200 && !response.fromServiceWorker()) files.set(response.url(), bytes);
  });
  return (pattern) => [...files].filter(([url]) => pattern.test(url)).reduce((sum, [, bytes]) => sum + bytes, 0);
};

/** "MacBookAir10,1, Apple M1, 8 cores, 16 GB, macOS 15.1, Node v24" */
export const machine = () => {
  const mac = (name) => execFileSync('sysctl', ['-n', name], { encoding: 'utf8' }).trim();
  const system =
    process.platform === 'darwin'
      ? `macOS ${execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()}`
      : `${os.type()} ${os.release()}`;
  return [
    ...(process.platform === 'darwin' ? [mac('hw.model')] : []),
    os.cpus()[0].model,
    `${os.cpus().length} cores`,
    `${Math.round(os.totalmem() / 2 ** 30)} GB`,
    system
  ].join(', ');
};

/** The 1-minute load average, one decimal. Above the core count, latencies are inflated. */
export const load = () => Number(os.loadavg()[0].toFixed(1));
