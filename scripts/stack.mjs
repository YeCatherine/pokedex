#!/usr/bin/env node
/**
 * The Pokédex services on one machine, started in dependency order, each
 * gated on its health check, stopped together with Ctrl-C.
 *
 *   pnpm stack                 offline: fixture catalogue, search, drops, API
 *   pnpm stack --live          catalogue from PokeAPI instead of the fixtures; search
 *                              and drops use the real corpus (data/pokeapi-corpus.json)
 *                              and the real visual index, not the 30 fixture creatures
 *   pnpm stack --llm ollama:qwen3:1.7b   answers written by a local model
 *   pnpm stack --check         probe a running stack and exit 0 / 1
 *
 * Ports (override with STACK_<NAME>_PORT): fixtures 5203, search 5310,
 * drops 5222, api 5204; the table is scripts/ports.mjs, shared with
 * `pnpm dev`. Logs: .stack/logs/<service>.log.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stackPorts } from './ports.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const PORTS = stackPorts();
const url = (p) => `http://127.0.0.1:${p}`;
const live = flag('live');
const llm = option('llm');
// The binary `cargo build --release` makes: the [[bin]] name in services/drops-rs/Cargo.toml.
export const DROPS_BIN = join(ROOT, 'services/drops-rs/target/release/pokedex-drops-rs');
// Live, every service answers about the real species: the search corpus built by
// `python -m pokedex_search.live_corpus` and the visual index the web app ships.
export const LIVE_CORPUS = join(ROOT, 'services/search/data/pokeapi-corpus.json');
export const LIVE_VISUAL_INDEX = join(ROOT, 'packages/pokedex/public/visual-index.json');

/** Each service: how to start it and how to know it is ready. */
export const SERVICES = [
  {
    name: 'fixtures',
    skip: live,
    role: 'PokeAPI-shaped catalogue (30 invented creatures) and the offline web build',
    cmd: [process.execPath, ['packages/pokedex/e2e/fixtures/server.js']],
    env: { PORT: PORTS.fixtures, BUILD_DIR: 'build-e2e-adapter' },
    health: `${url(PORTS.fixtures)}/api/v2/pokemon-species?limit=1`
  },
  {
    name: 'search',
    role: 'Python (FastAPI): NL question → filter, hybrid retrieval, grounded answers',
    cwd: 'services/search',
    cmd: ['uv', ['run', 'uvicorn', 'pokedex_search.app:app', '--host', '127.0.0.1', '--port', String(PORTS.search)]],
    env: {
      ...(llm ? { SEARCH_ANSWER_LLM: llm } : {}),
      ...(live ? { SEARCH_CORPUS: LIVE_CORPUS, DESCRIBE_INDEX: LIVE_VISUAL_INDEX } : {})
    },
    health: `${url(PORTS.search)}/health`,
    timeoutMs: 120_000
  },
  {
    name: 'drops',
    role: 'Rust (axum): deterministic spawns per map cell, server-side catch rules',
    cmd: existsSync(DROPS_BIN)
      ? [DROPS_BIN, []]
      : ['cargo', ['run', '--release', '--quiet', '--manifest-path', 'services/drops-rs/Cargo.toml']],
    env: {
      PORT: PORTS.drops,
      DROPS_DB: process.env.DROPS_DB || ':memory:',
      ...(live ? { CATALOGUE_PATH: LIVE_CORPUS } : {})
    },
    health: `${url(PORTS.drops)}/health`,
    timeoutMs: 600_000
  },
  {
    name: 'api',
    role: 'NestJS gateway: REST + GraphQL, cache, budgets, traceparent to every service',
    cmd: [process.execPath, ['packages/pokedex-api/dist/main.js']],
    env: {
      PORT: PORTS.api,
      HOST: '127.0.0.1',
      POKEAPI_UPSTREAM_URL: live ? 'https://pokeapi.co/api/v2/' : `${url(PORTS.fixtures)}/api/v2/`,
      SEARCH_SERVICE_URL: url(PORTS.search),
      DROPS_SERVICE_URL: url(PORTS.drops),
      CORS_ORIGINS:
        process.env.CORS_ORIGINS ||
        // the dev server and the offline web build the fixtures server serves
        [
          `http://localhost:${PORTS.web}`,
          url(PORTS.web),
          `http://localhost:${PORTS.fixtures}`,
          url(PORTS.fixtures)
        ].join(',')
    },
    health: `${url(PORTS.api)}/health/ready`,
    ready: (body) => body?.status === 'ok'
  }
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function probe(service) {
  try {
    const res = await fetch(service.health, { signal: AbortSignal.timeout(2000) });
    if (res.status !== 200) return { ok: false, detail: `HTTP ${res.status}` };
    const body = await res.json().catch(() => null);
    if (service.ready && !service.ready(body)) return { ok: false, detail: JSON.stringify(body) };
    return { ok: true, detail: 'ready' };
  } catch (error) {
    return { ok: false, detail: error.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

async function check() {
  let ok = true;
  for (const s of SERVICES.filter((s) => !s.skip)) {
    const r = await probe(s);
    ok &&= r.ok;
    console.log(`${r.ok ? '✔' : '✘'} ${s.name.padEnd(9)} ${s.health}  ${r.detail}`);
  }
  process.exit(ok ? 0 : 1);
}

async function up() {
  const logs = join(ROOT, '.stack/logs');
  mkdirSync(logs, { recursive: true });
  const children = [];
  const stop = (code) => {
    for (const c of children.reverse()) if (c.exitCode === null) c.kill('SIGTERM');
    process.exit(code);
  };
  process.on('SIGINT', () => stop(0));
  process.on('SIGTERM', () => stop(0));

  for (const s of SERVICES.filter((s) => !s.skip)) {
    if ((await probe(s)).ok) {
      console.log(`• ${s.name}: already running at ${s.health}`);
      continue;
    }
    const out = openSync(join(logs, `${s.name}.log`), 'w');
    const [cmd, cmdArgs] = s.cmd;
    const child = spawn(cmd, cmdArgs, {
      cwd: join(ROOT, s.cwd ?? '.'),
      env: { ...process.env, ...Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, String(v)])) },
      stdio: ['ignore', out, out]
    });
    child.on('error', (error) => {
      child.spawnError = error;
    });
    children.push(child);
    const deadline = Date.now() + (s.timeoutMs ?? 30_000);
    process.stdout.write(`… ${s.name}: starting`);
    for (;;) {
      if (child.spawnError) {
        console.log(`\n✘ ${s.name} could not start: ${child.spawnError.message} (is ${cmd} installed?)`);
        return stop(1);
      }
      if (child.exitCode !== null) {
        console.log(`\n✘ ${s.name} exited (${child.exitCode}); see .stack/logs/${s.name}.log`);
        return stop(1);
      }
      const r = await probe(s);
      if (r.ok) break;
      if (Date.now() > deadline) {
        console.log(`\n✘ ${s.name} not ready: ${r.detail}; see .stack/logs/${s.name}.log`);
        return stop(1);
      }
      await sleep(500);
    }
    console.log(`\r✔ ${s.name.padEnd(9)} ${s.health}\n  ${s.role}`);
  }
  console.log(`
Pokédex stack ready (${live ? 'live PokeAPI' : 'offline fixtures'}${llm ? `, answers by ${llm}` : ''}).
  GraphQL      ${url(PORTS.api)}/graphql
  Readiness    ${url(PORTS.api)}/health/ready
  Web (dev)    REACT_APP_GRAPHQL_URL=${url(PORTS.api)}/graphql PORT=${PORTS.web} pnpm --filter @monorepo/pokemon-app run start
  Mobile       cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=${url(PORTS.api)}/graphql npx expo start
Ctrl-C stops every service started here.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (flag('check')) await check();
  else await up();
}
