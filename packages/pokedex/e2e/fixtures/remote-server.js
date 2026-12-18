#!/usr/bin/env node
/**
 * Serves the Compare remote (the build of vite.remote.config.ts) from its
 * own origin, the way a separately deployed remote would be: static files
 * with CORS (the host loads them as cross-origin ES modules), no caching.
 *
 * With REMOTE_FAULTS=1, tests can switch the remote's behaviour:
 *   POST /__remote/mode {"mode": "up" | "down" | "error" | "slow", "delayMs": 3000}
 *     up     serve normally (the default)
 *     down   drop every connection without an answer, like a host that is gone
 *     error  answer every file with 500
 *     slow   answer after delayMs
 *   GET  /__remote/requests  paths requested since the last mode change
 *
 * Usage: PORT=5205 REMOTE_DIR=build-remote node e2e/fixtures/remote-server.js
 * Never contacts the network.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 5205);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '../..', process.env.REMOTE_DIR || 'build-remote');
const FAULTS_ENABLED = process.env.REMOTE_FAULTS === '1';
const MIME = { '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.map': 'application/json' };

let mode = { mode: 'up', delayMs: 0 };
let requests = [];

const send = (res, status, type, body) => {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    // Lets the host page see sizes and timings of these files (Resource Timing), as a CDN would.
    'Timing-Allow-Origin': '*',
    'Cache-Control': 'no-store'
  });
  res.end(body);
};

const serveFile = (req, res, pathname) => {
  const file = path.join(ROOT, path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile())
    return send(res, 404, 'text/plain', 'Not found');
  return send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
};

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, `http://${HOST}:${PORT}`);

  if (FAULTS_ENABLED && pathname === '/__remote/mode' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const next = JSON.parse(body || '{}');
      if (!['up', 'down', 'error', 'slow'].includes(next.mode)) return send(res, 400, 'text/plain', 'bad mode');
      mode = { mode: next.mode, delayMs: Number(next.delayMs) || 0 };
      requests = [];
      return send(res, 200, 'application/json', JSON.stringify(mode));
    });
    return;
  }
  if (FAULTS_ENABLED && pathname === '/__remote/requests')
    return send(res, 200, 'application/json', JSON.stringify(requests));

  requests.push(pathname);
  if (mode.mode === 'down') return req.socket.destroy();
  if (mode.mode === 'error') return send(res, 500, 'text/plain', 'Remote unavailable');
  if (mode.mode === 'slow') return setTimeout(() => serveFile(req, res, pathname), mode.delayMs);
  return serveFile(req, res, pathname);
});

if (!fs.existsSync(path.join(ROOT, 'remoteEntry.js'))) {
  console.error(`No remote build in ${ROOT}; run "yarn build:remote" first.`);
  process.exit(1);
}
server.listen(PORT, HOST, () => console.log(`compare remote on http://${HOST}:${PORT}/ (build: ${ROOT})`));
