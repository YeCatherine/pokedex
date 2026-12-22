#!/usr/bin/env node
/**
 * Load generator for the GraphQL gateway. No dependencies: Node's fetch, a
 * fixed number of workers and a fixed duration. Objectives: docs/slo.md.
 *
 *   node scripts/load/graphql-load.mjs --mode paced --rps 1.5 --duration 180 --concurrency 4
 *   node scripts/load/graphql-load.mjs --mode overload --concurrency 16 --duration 15
 *   node scripts/load/graphql-load.mjs --mode capacity --url http://127.0.0.1:7304/graphql --concurrency 8 --duration 20 --ops list
 *
 * --mode paced      a client inside the per-client rate limit; checked against the SLOs
 * --mode overload   a client far over it; checks that the gateway sheds fast and fails nothing
 * --mode capacity   as fast as the workers go; reported, not checked (needs a gateway
 *                   whose RATE_LIMIT and READ_BUDGET are raised, or it measures the limiter)
 * --url             default http://127.0.0.1:8080/graphql
 * --concurrency     workers, default 4;  --duration seconds, default 30
 * --rps             total requests per second (paced mode), spread evenly
 * --ops             list,search (default both, alternating)
 * --timeout-ms      per request, default 10000
 * --docker-prefix   also record `docker stats` for containers whose name starts with this
 * --out             base path: writes <base>.json and <base>.md
 * --label           free text stored in the result
 *
 * Exit code 1 when a checked mode breaches an objective, 2 on bad arguments.
 * Every request is sent to the URL given; nothing else is contacted.
 */
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import { promisify } from "node:util";
import { classify, summarize } from "./stats.mjs";
import { SLOS, evaluate } from "./slos.mjs";

const run = promisify(execFile);

const CATALOG_PAGE = `query CatalogPage($first: Int!, $after: String) {
  species(first: $first, after: $after) {
    totalCount
    edges { node { id name } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const SEARCH = `query Search($q: String!, $first: Int) {
  search(q: $q, first: $first) { hits { id name score why } }
}`;
const QUESTIONS = [
  "fast water creatures",
  "what does ripplet evolve into",
  "ripplet",
  "rippelt",
  "fire type with high attack",
  "rock creatures",
  "flying type",
  "glimmerfin"
];

/** The i-th request of an operation: { op, body }. Deterministic, so runs are comparable. */
export function buildRequest(op, i) {
  if (op === "list") {
    return { op, body: { operationName: "CatalogPage", query: CATALOG_PAGE, variables: { first: i % 2 === 0 ? 20 : 10 } } };
  }
  if (op === "search") {
    return { op, body: { operationName: "Search", query: SEARCH, variables: { q: QUESTIONS[i % QUESTIONS.length], first: 10 } } };
  }
  throw new Error(`unknown op "${op}"`);
}

function parseArgs(argv) {
  const opts = {
    url: "http://127.0.0.1:8080/graphql",
    mode: "paced",
    concurrency: 4,
    duration: 30,
    rps: null,
    ops: ["list", "search"],
    timeoutMs: 10_000,
    dockerPrefix: null,
    out: null,
    label: ""
  };
  const num = (name, v, min) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min) throw new Error(`--${name} needs a number >= ${min}`);
    return n;
  };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!flag?.startsWith("--") || value === undefined) throw new Error(`bad argument "${flag}"`);
    switch (flag.slice(2)) {
      case "url": opts.url = value; break;
      case "mode": opts.mode = value; break;
      case "concurrency": opts.concurrency = num("concurrency", value, 1); break;
      case "duration": opts.duration = num("duration", value, 1); break;
      case "rps": opts.rps = num("rps", value, 0.01); break;
      case "ops": opts.ops = value.split(","); break;
      case "timeout-ms": opts.timeoutMs = num("timeout-ms", value, 1); break;
      case "docker-prefix": opts.dockerPrefix = value; break;
      case "out": opts.out = value; break;
      case "label": opts.label = value; break;
      default: throw new Error(`unknown option "${flag}"`);
    }
  }
  if (!["paced", "overload", "capacity"].includes(opts.mode)) throw new Error("--mode is paced, overload or capacity");
  for (const op of opts.ops) buildRequest(op, 0);
  if (opts.mode === "paced" && !opts.rps) throw new Error("--mode paced needs --rps");
  return opts;
}

async function dockerStats(prefix) {
  if (!prefix) return null;
  try {
    const { stdout } = await run("docker", ["stats", "--no-stream", "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}"], { timeout: 20_000 });
    return stdout
      .trim()
      .split("\n")
      .filter((l) => l.startsWith(prefix))
      .map((l) => {
        const [name, cpu, mem] = l.split("|");
        return { name, cpu, mem };
      });
  } catch (error) {
    return { unavailable: String(error.message).split("\n")[0] };
  }
}

async function send(url, request, timeoutMs) {
  const t0 = performance.now();
  let status = 0;
  let body = null;
  let error = null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    status = res.status;
    body = await res.json().catch(() => null);
  } catch (e) {
    error = e?.name ?? "Error";
  }
  const ms = performance.now() - t0;
  return { ...classify({ status, body, error }), op: request.op, ms };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const machine = {
    platform: `${os.platform()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model ?? "unknown",
    cpus: os.cpus().length,
    memoryGiB: Math.round(os.totalmem() / 2 ** 30),
    node: process.version
  };
  const loadStart = os.loadavg();
  let loadMax = loadStart[0];
  const sampler = setInterval(() => { loadMax = Math.max(loadMax, os.loadavg()[0]); }, 2000);
  const dockerBefore = await dockerStats(opts.dockerPrefix);

  const samples = [];
  const lag = [];
  const startedAt = new Date();
  const t0 = performance.now();
  const endAt = t0 + opts.duration * 1000;
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      let scheduled = null;
      if (opts.rps) {
        scheduled = t0 + (i * 1000) / opts.rps;
        if (scheduled >= endAt) return;
        const wait = scheduled - performance.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      } else if (performance.now() >= endAt) {
        return;
      }
      if (scheduled !== null) lag.push(Math.max(0, performance.now() - scheduled));
      const op = opts.ops[i % opts.ops.length];
      samples.push(await send(opts.url, buildRequest(op, Math.floor(i / opts.ops.length)), opts.timeoutMs));
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency }, worker));
  const elapsedS = (performance.now() - t0) / 1000;
  clearInterval(sampler);
  const loadEnd = os.loadavg();
  const dockerAfter = await dockerStats(opts.dockerPrefix);

  const summary = summarize(samples);
  const checks = opts.mode === "capacity" ? null : evaluate(summary, opts.mode);
  const result = {
    label: opts.label,
    startedAt: startedAt.toISOString(),
    config: { url: opts.url, mode: opts.mode, concurrency: opts.concurrency, durationS: opts.duration, rps: opts.rps, ops: opts.ops, timeoutMs: opts.timeoutMs },
    machine,
    load: { oneMinuteAvgStart: loadStart[0], oneMinuteAvgEnd: loadEnd[0], oneMinuteAvgMaxSampled: Math.round(loadMax * 100) / 100, note: "kernel load average (smoothed), not CPU %" },
    docker: dockerBefore || dockerAfter ? { before: dockerBefore, after: dockerAfter } : null,
    elapsedS: Math.round(elapsedS * 10) / 10,
    throughputRps: Math.round((samples.length / elapsedS) * 100) / 100,
    schedulerLagMs: lag.length ? { max: Math.round(Math.max(...lag)), over100ms: lag.filter((l) => l > 100).length } : null,
    summary,
    slo: checks ? { objectives: SLOS, checks, pass: checks.every((c) => c.pass) } : null
  };

  const md = toMarkdown(result);
  if (opts.out) {
    writeFileSync(`${opts.out}.json`, JSON.stringify(result, null, 2) + "\n");
    writeFileSync(`${opts.out}.md`, md);
  }
  process.stdout.write(md);
  if (checks && !result.slo.pass) process.exitCode = 1;
}

const fmt = (v) => (v === null || v === undefined ? "-" : String(v));

export function toMarkdown(r) {
  const c = r.config;
  const lines = [];
  lines.push(`## ${r.label || "load run"}`, "");
  lines.push(`- started: ${r.startedAt}`);
  lines.push(`- target: ${c.url}, mode ${c.mode}, ${c.concurrency} workers${c.rps ? `, paced at ${c.rps} req/s` : ""}, ${c.durationS} s (ran ${r.elapsedS} s), ops ${c.ops.join("+")}`);
  lines.push(`- machine: ${r.machine.cpu}, ${r.machine.cpus} cores, ${r.machine.memoryGiB} GiB, ${r.machine.platform}, node ${r.machine.node}`);
  lines.push(`- load average (1 min): start ${r.load.oneMinuteAvgStart.toFixed(2)}, end ${r.load.oneMinuteAvgEnd.toFixed(2)}, max sampled ${r.load.oneMinuteAvgMaxSampled} (smoothed kernel figure, not CPU %)`);
  if (r.docker) {
    const show = (d) => (Array.isArray(d) ? d.map((x) => `${x.name} ${x.cpu} ${x.mem}`).join("; ") : d ? d.unavailable : "-");
    lines.push(`- containers before: ${show(r.docker.before)}`, `- containers after: ${show(r.docker.after)}`);
  }
  lines.push(`- requests: ${r.summary.overall.requests}, ${r.throughputRps} req/s achieved`);
  if (r.schedulerLagMs) lines.push(`- pacing: max start delay ${r.schedulerLagMs.max} ms, ${r.schedulerLagMs.over100ms} requests started more than 100 ms late`);
  lines.push("", "| operation | requests | ok | refused (429/budget) | failed | error rate | p50 ms | p95 ms | p99 ms | max ms |", "|---|---|---|---|---|---|---|---|---|---|");
  const row = (name, g) => {
    const l = g.latencyOk;
    const rate = g.errorRate === null ? "-" : `${(g.errorRate * 100).toFixed(2)}%`;
    return `| ${name} | ${g.requests} | ${g.ok} | ${g.limited} | ${g.failed} | ${rate} | ${fmt(l.p50)} | ${fmt(l.p95)} | ${fmt(l.p99)} | ${fmt(l.max)} |`;
  };
  for (const [op, g] of Object.entries(r.summary.byOp)) lines.push(row(op, g));
  lines.push(row("all", r.summary.overall));
  const o = r.summary.overall;
  if (o.limited) lines.push("", `Refused responses: ${o.limited}, latency p50 ${fmt(o.latencyLimited.p50)} ms, p95 ${fmt(o.latencyLimited.p95)} ms, max ${fmt(o.latencyLimited.max)} ms.`);
  if (Object.keys(o.reasons).length) lines.push("", `Reasons: ${Object.entries(o.reasons).map(([k, v]) => `${k} x${v}`).join(", ")}`);
  if (r.slo) {
    lines.push("", `SLO check (${r.slo.pass ? "PASS" : "FAIL"}):`, "", "| check | target | actual | result |", "|---|---|---|---|");
    for (const k of r.slo.checks) lines.push(`| ${k.name} | ${k.target} | ${k.actual} | ${k.pass ? "pass" : "FAIL"} |`);
  } else {
    lines.push("", "No SLO check in capacity mode.");
  }
  return lines.join("\n") + "\n";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(2);
  });
}
