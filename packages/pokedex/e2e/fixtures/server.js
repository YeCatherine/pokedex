#!/usr/bin/env node
/**
 * Offline fixture server for tests and demos.
 *
 *   /api/v2/...          PokeAPI-shaped JSON built from ./creatures.js
 *   /sprites/pokemon/... generated SVG artwork (served for the .png paths the app requests)
 *   /fixtures/logo.svg   header logo
 *   /pokedex/...         the production build in BUILD_DIR, with SPA fallback
 *
 * With STATIC_HOST=gh-pages there is no SPA fallback; the build is served the
 * way GitHub Pages serves it: a directory serves its index.html, and a
 * missing file serves BUILD_DIR/404.html with status 404 (or a bare 404).
 *
 * With FIXTURE_FAULTS=1, tests can make API paths fail on purpose:
 *   POST   /__fixtures/faults  {"path": "/api/v2/pokemon/cloudseal", "status": 503}
 *   DELETE /__fixtures/faults  clears every fault
 *
 * Usage: PORT=5207 BUILD_DIR=build-e2e node e2e/fixtures/server.js
 * Never contacts the network.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const data = require('./creatures');

const PORT = Number(process.env.PORT || 5207);
const HOST = process.env.HOST || '127.0.0.1';
const BUILD_DIR = path.resolve(__dirname, '../..', process.env.BUILD_DIR || 'build-e2e');
const BASE = '/pokedex/';
const FAULTS_ENABLED = process.env.FIXTURE_FAULTS === '1';
const GH_PAGES = process.env.STATIC_HOST === 'gh-pages';
/** API pathname -> HTTP status to answer instead of the fixture. */
const faults = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain'
};

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

const json = (res, body) =>
  body ? send(res, 200, 'application/json', JSON.stringify(body)) : send(res, 404, 'text/plain', 'Not Found');

function api(res, segments, query) {
  const [resource, key] = segments;
  switch (resource) {
    case 'pokemon-species':
      return key ? json(res, data.species(key)) : json(res, data.speciesList(Number(query.get('limit') || 20), Number(query.get('offset') || 0)));
    case 'pokemon':
      return json(res, key && data.pokemon(key));
    case 'move':
      return json(res, key && data.move(key));
    case 'evolution-chain':
      return json(res, key && data.evolutionChain(key));
    case 'language':
      return json(res, data.languages());
    default:
      return json(res, null);
  }
}

/** GitHub Pages semantics: no rewrites, 404.html for anything missing. */
function serveBuildLikeGitHubPages(res, pathname) {
  const relative = decodeURIComponent(pathname.slice(BASE.length));
  let file = path.join(BUILD_DIR, relative);
  if (file.startsWith(BUILD_DIR) && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    file = path.join(file, 'index.html');
  }
  if (file.startsWith(BUILD_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
  }
  const notFound = path.join(BUILD_DIR, '404.html');
  if (fs.existsSync(notFound)) {
    return send(res, 404, MIME['.html'], fs.readFileSync(notFound));
  }
  return send(res, 404, 'text/plain', 'Not Found');
}

function serveBuild(res, pathname) {
  if (GH_PAGES) {
    return serveBuildLikeGitHubPages(res, pathname);
  }
  const relative = decodeURIComponent(pathname.slice(BASE.length));
  let file = path.join(BUILD_DIR, relative);
  if (!file.startsWith(BUILD_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(BUILD_DIR, 'index.html');
  }
  if (!fs.existsSync(file)) {
    return send(res, 500, 'text/plain', `No build at ${BUILD_DIR}; run "yarn e2e:build" first.`);
  }
  return send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);
  const { pathname } = url;

  if (FAULTS_ENABLED && pathname === '/__fixtures/faults') {
    if (req.method === 'DELETE') {
      faults.clear();
      return send(res, 204, 'text/plain', '');
    }
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    return req.on('end', () => {
      const { path: faultPath, status } = JSON.parse(body);
      faults.set(faultPath, Number(status));
      send(res, 204, 'text/plain', '');
    });
  }
  if (pathname.startsWith('/api/v2/')) {
    if (faults.has(pathname)) {
      return send(res, faults.get(pathname), 'text/plain', 'injected fault');
    }
    return api(res, pathname.slice('/api/v2/'.length).split('/').filter(Boolean), url.searchParams);
  }
  const sprite = pathname.match(/^\/sprites\/pokemon\/(?:other\/official-artwork\/)?(\d+)\.png$/);
  if (sprite) {
    return send(res, 200, 'image/svg+xml', data.artwork(sprite[1]));
  }
  if (pathname === '/fixtures/logo.svg') {
    return send(res, 200, 'image/svg+xml', data.logo());
  }
  if (pathname === '/' || pathname === '/pokedex') {
    res.writeHead(302, { Location: BASE });
    return res.end();
  }
  if (pathname.startsWith(BASE)) {
    return serveBuild(res, pathname);
  }
  return send(res, 404, 'text/plain', 'Not Found');
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`fixture server on http://${HOST}:${PORT}${BASE} (build: ${BUILD_DIR})`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
