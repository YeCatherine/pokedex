#!/usr/bin/env node
/**
 * Local server for the Camera page's browser tests and evaluations, so they
 * run with no network: the app build plus the model files, sprites and
 * language data that scripts/vision-cache.mjs downloaded into the cache
 * outside the repo.
 *
 *   /pokedex/...          BUILD_DIR, with SPA fallback
 *   /models/<model>/...   VISION_CACHE/models/<model>/... (Transformers.js files)
 *   /tessdata/<file>      VISION_CACHE/tessdata/<file> (Tesseract language data)
 *   /sprites/pokemon/...  VISION_CACHE/sprites/ (PokeAPI sprite set), 404 when not cached
 *   /api/...              404: the Camera page needs no API
 *
 * PORT (default 7250), BUILD_DIR (default build-e2e-camera), VISION_CACHE
 * (default ~/.cache/pokedex-vision). Never contacts the network.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 7250);
const BUILD_DIR = path.resolve(here, '../..', process.env.BUILD_DIR || 'build-e2e-camera');
const CACHE = path.resolve(process.env.VISION_CACHE || path.join(os.homedir(), '.cache', 'pokedex-vision'));
const BASE = '/pokedex/';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.gz': 'application/gzip',
  '.webmanifest': 'application/manifest+json'
};

const send = (res, file, extraHeaders = {}) => {
  const stat = fs.statSync(file);
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    ...extraHeaders
  });
  fs.createReadStream(file).pipe(res);
};

const inside = (root, rel) => {
  const file = path.resolve(root, rel);
  return file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
};

const notFound = (res) => {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
};

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url, `http://${req.headers.host}`);
    const p = decodeURIComponent(pathname);
    if (p.startsWith('/models/')) {
      const file = inside(path.join(CACHE, 'models'), p.slice('/models/'.length));
      return file ? send(res, file) : notFound(res);
    }
    if (p.startsWith('/tessdata/')) {
      const file = inside(path.join(CACHE, 'tessdata'), p.slice('/tessdata/'.length));
      return file ? send(res, file) : notFound(res);
    }
    if (p.startsWith('/sprites/pokemon/')) {
      const name = `PokeAPI_sprites_master_sprites_pokemon_${p.slice('/sprites/pokemon/'.length).replace(/\//g, '_')}`;
      const file = inside(path.join(CACHE, 'sprites'), name);
      return file ? send(res, file) : notFound(res);
    }
    if (p === '/' || p === BASE.slice(0, -1)) {
      res.writeHead(302, { Location: BASE });
      return res.end();
    }
    if (p.startsWith(BASE)) {
      const rel = p.slice(BASE.length) || 'index.html';
      const file = inside(BUILD_DIR, rel);
      if (file) return send(res, file, rel === 'service-worker.js' ? { 'Service-Worker-Allowed': BASE } : {});
      // SPA fallback for routes; a missing asset stays a 404.
      if (!path.extname(rel)) return send(res, path.join(BUILD_DIR, 'index.html'));
    }
    return notFound(res);
  })
  .listen(PORT, '127.0.0.1', () => console.log(`camera fixtures on http://127.0.0.1:${PORT}${BASE}`));
