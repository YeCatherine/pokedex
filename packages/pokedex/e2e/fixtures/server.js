#!/usr/bin/env node
/**
 * Offline fixture server for tests and demos.
 *
 *   /api/v2/...          PokeAPI-shaped JSON built from ./creatures.js
 *   /sprites/pokemon/... generated artwork for the .png paths the app requests:
 *                        SVG for browsers, a real PNG for clients whose Accept
 *                        header leaves SVG out (React Native)
 *   /fixtures/logo.svg   header logo
 *   /fixtures/visual-index.json  "describe it" index of the fixture catalogue
 *   /fixtures/species-names.json creature names per UI language for the fixture
 *                        catalogue (scripts/speciesNames.cjs --fixtures); the
 *                        e2e builds and pnpm dev:offline point
 *                        VITE_SPECIES_NAMES_URL here
 *   /pokedex/species-names.json  the same table in place of the real one the
 *                        build ships, for the service worker's precache
 *
 * /fixtures/* and the sprites allow any origin (CORS), so a Vite dev server on
 * another port (pnpm dev:offline) can fetch them.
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
 * A browser context that carries the cookie fixture-offline=1 gets no answer
 * at all (the connection is dropped), as if its network were down. Unlike
 * Playwright's setOffline, this also cuts the service worker's own fetches,
 * and it only affects that context, so parallel tests are unaffected (see
 * e2e/fixtures/offline.ts).
 *
 * A context with the cookie fixture-build=next is served the app from
 * BUILD_DIR_NEXT (default build-e2e-next) instead: the next release
 * deployed to the same origin, for upgrade tests. Other contexts still get
 * BUILD_DIR.
 *
 * BASE_PATH (default /pokedex/) is where the build is served; the GitHub
 * Pages demo is built for /pokedex-monorepo/. With STATIC_ONLY=1 the server
 * is a plain static host: only the build, none of the API, sprite or
 * fixture routes above (the static demo carries its own data, see
 * scripts/build-pages-demo.mjs).
 *
 * Usage: PORT=5207 BUILD_DIR=build-e2e node e2e/fixtures/server.js
 * Never contacts the network.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const data = require('./creatures');
const { entryFrom } = require('../../scripts/visualIndex.cjs');
const { fixtureNames } = require('../../scripts/speciesNames.cjs');

/** The "describe it" index of the fixture catalogue, built the same way as the real one. */
const visualIndex = () => ({
  version: 1,
  source: 'fixtures',
  entries: data.CREATURES.map(([, name]) => entryFrom(data.species(name), data.pokemon(name))).filter(Boolean)
});

const PORT = Number(process.env.PORT || 5207);
const HOST = process.env.HOST || '127.0.0.1';
const BUILD_DIR = path.resolve(__dirname, '../..', process.env.BUILD_DIR || 'build-e2e');
/** The next release of the same app, for upgrade tests (see the fixture-build cookie). */
const BUILD_DIR_NEXT = path.resolve(__dirname, '../..', process.env.BUILD_DIR_NEXT || 'build-e2e-next');
const BASE = (process.env.BASE_PATH || '/pokedex/').replace(/\/?$/, '/');
const STATIC_ONLY = process.env.STATIC_ONLY === '1';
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

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

/** For the fixture assets other origins load (pnpm dev:offline runs the app on its own port). */
const ANY_ORIGIN = { 'Access-Control-Allow-Origin': '*' };

const json = (res, body) =>
  body ? send(res, 200, 'application/json', JSON.stringify(body)) : send(res, 404, 'text/plain', 'Not Found');

function api(res, segments, query) {
  const [resource, key] = segments;
  switch (resource) {
    case 'pokemon-species':
      return key
        ? json(res, data.species(key))
        : json(res, data.speciesList(Number(query.get('limit') || 20), Number(query.get('offset') || 0)));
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
function serveBuildLikeGitHubPages(res, pathname, dir) {
  const relative = decodeURIComponent(pathname.slice(BASE.length));
  let file = path.join(dir, relative);
  if (file.startsWith(dir) && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    file = path.join(file, 'index.html');
  }
  if (file.startsWith(dir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
  }
  const notFound = path.join(dir, '404.html');
  if (fs.existsSync(notFound)) {
    return send(res, 404, MIME['.html'], fs.readFileSync(notFound));
  }
  return send(res, 404, 'text/plain', 'Not Found');
}

function serveBuild(res, pathname, dir) {
  if (GH_PAGES) {
    return serveBuildLikeGitHubPages(res, pathname, dir);
  }
  const relative = decodeURIComponent(pathname.slice(BASE.length));
  let file = path.join(dir, relative);
  if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(dir, 'index.html');
  }
  if (!fs.existsSync(file)) {
    return send(res, 500, 'text/plain', `No build at ${dir}; run "pnpm e2e:build" first.`);
  }
  return send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
}

const OFFLINE_COOKIE = /(?:^|;\s*)fixture-offline=1(?:;|$)/;
const NEXT_BUILD_COOKIE = /(?:^|;\s*)fixture-build=next(?:;|$)/;

const server = http.createServer((req, res) => {
  if (OFFLINE_COOKIE.test(req.headers.cookie || '')) {
    req.socket.destroy();
    return;
  }
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);
  const { pathname } = url;

  if (STATIC_ONLY) {
    if (pathname === '/' || `${pathname}/` === BASE) {
      res.writeHead(302, { Location: BASE });
      return res.end();
    }
    return pathname.startsWith(BASE) ? serveBuild(res, pathname, BUILD_DIR) : send(res, 404, 'text/plain', 'Not Found');
  }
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
    if (!String(req.headers.accept || '').includes('image/svg+xml')) {
      return send(res, 200, 'image/png', data.artworkPng(sprite[1]), ANY_ORIGIN);
    }
    return send(res, 200, 'image/svg+xml', data.artwork(sprite[1]), ANY_ORIGIN);
  }
  if (pathname === '/fixtures/logo.svg') {
    return send(res, 200, 'image/svg+xml', data.logo(), ANY_ORIGIN);
  }
  if (pathname === '/fixtures/visual-index.json') {
    return send(res, 200, MIME['.json'], JSON.stringify(visualIndex()), ANY_ORIGIN);
  }
  if (pathname === '/fixtures/species-names.json' || pathname === `${BASE}species-names.json`) {
    return send(res, 200, MIME['.json'], JSON.stringify(fixtureNames(data)), ANY_ORIGIN);
  }
  if (pathname.startsWith('/fixtures/')) {
    return send(res, 404, 'text/plain', 'Not Found', ANY_ORIGIN);
  }
  if (pathname === '/' || `${pathname}/` === BASE) {
    res.writeHead(302, { Location: BASE });
    return res.end();
  }
  if (pathname.startsWith(BASE)) {
    return serveBuild(res, pathname, NEXT_BUILD_COOKIE.test(req.headers.cookie || '') ? BUILD_DIR_NEXT : BUILD_DIR);
  }
  return send(res, 404, 'text/plain', 'Not Found');
});

server.listen(PORT, HOST, () => {
  console.log(`fixture server on http://${HOST}:${PORT}${BASE} (build: ${BUILD_DIR})`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
