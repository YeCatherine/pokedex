#!/usr/bin/env node
// End-to-end check of the observability stack: one Ask question through the
// gateway, then its trace in Tempo with the GenAI attributes on the model call,
// and the model-call metrics in Prometheus.
//
//   node deploy/observability/e2e.mjs [--out trace.json]
//
// Needs the stack up (pnpm obs:up), and pokedex-api and the search service
// running with OTEL_EXPORTER_OTLP_ENDPOINT pointing at the collector and the
// search service with a model for answers (SEARCH_ANSWER_LLM=ollama:qwen3:1.7b).
// Settings: API_URL (http://127.0.0.1:3100), TEMPO_URL (http://127.0.0.1:7274),
// PROMETHEUS_URL (http://127.0.0.1:7273), ASK (the question).
import { writeFileSync } from "node:fs";

const API = process.env.API_URL ?? "http://127.0.0.1:3100";
const TEMPO = process.env.TEMPO_URL ?? "http://127.0.0.1:7274";
const PROMETHEUS = process.env.PROMETHEUS_URL ?? "http://127.0.0.1:7273";
const ASK = process.env.ASK ?? "fastest water creature";
const out = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : undefined;

const MODEL_CALL = [
  "gen_ai.operation.name",
  "gen_ai.provider.name",
  "gen_ai.request.model",
  "pokedex.fallback",
];
const USAGE = ["gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exit(1);
};

async function until(what, fn, timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      last = e;
    }
    await sleep(2000);
  }
  fail(`${what} within ${timeoutMs / 1000}s${last ? `: ${last.message}` : ""}`);
}

const attrValue = (v) =>
  v.stringValue ??
  (v.intValue !== undefined
    ? Number(v.intValue)
    : (v.boolValue ?? v.doubleValue));

/** Every span of an OTLP JSON trace with its service and its attributes as a plain object. */
function spansOf(trace) {
  const batches =
    trace.batches ?? trace.resourceSpans ?? trace.trace?.resourceSpans ?? [];
  return batches.flatMap((b) => {
    const service = attrValue(
      (b.resource?.attributes ?? []).find((a) => a.key === "service.name")
        ?.value ?? {},
    );
    return (b.scopeSpans ?? b.instrumentationLibrarySpans ?? []).flatMap((s) =>
      s.spans.map((span) => ({
        service,
        name: span.name,
        spanId: span.spanId,
        parentSpanId: span.parentSpanId || undefined,
        status: span.status?.code,
        attributes: Object.fromEntries(
          (span.attributes ?? []).map((a) => [a.key, attrValue(a.value)]),
        ),
      })),
    );
  });
}

// Tempo returns ids base64-encoded in the v1 JSON; normalise to hex.
const hex = (id) =>
  id && !/^[0-9a-f]+$/.test(id)
    ? Buffer.from(id, "base64").toString("hex")
    : id;

/** Model calls and tokens counted so far, over every provider (0 while there is no series yet). */
const COUNTERS = {
  calls: 'traces_span_metrics_calls_total{gen_ai_provider_name!=""}',
  "input tokens": "pokedex_llm_input_tokens_total",
  "output tokens": "pokedex_llm_output_tokens_total",
};
async function counters() {
  const entries = Object.entries(COUNTERS).map(async ([name, metric]) => {
    const r = await fetch(
      `${PROMETHEUS}/api/v1/query?query=${encodeURIComponent(`sum(${metric})`)}`,
    );
    const j = await r.json();
    return [name, Number(j.data.result[0]?.value[1] ?? 0)];
  });
  return Object.fromEntries(await Promise.all(entries));
}

/** The counters once a call is counted and nothing has changed for 45 s (three flushes and scrapes). */
async function settled() {
  let last = await counters();
  let since = Date.now();
  for (const end = Date.now() + 180_000; Date.now() < end; await sleep(3000)) {
    const now = await counters();
    if (JSON.stringify(now) !== JSON.stringify(last)) {
      last = now;
      since = Date.now();
    } else if (now.calls > 0 && Date.now() - since > 45_000) return now;
  }
  fail(`the metrics did not settle: ${JSON.stringify(last)}`);
}

const query = `query Ask($q: String!) { search(q: $q, first: 5, answer: true) { traceId answerStatus answer { provider model } } }`;
const ask = async () => {
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables: { q: ASK } }),
  });
  return res.json();
};
// The first question loads the local model, which can take longer than the
// gateway waits, so it is not the one checked. Once its metrics are in, the
// totals below can only rise by the checked question.
await ask();
const before = await settled();
const body = await ask();
const search = body.data?.search;
if (!search)
  fail(`the Ask query failed: ${JSON.stringify(body.errors ?? body)}`);
console.log(
  `asked "${ASK}": answerStatus=${search.answerStatus} model=${search.answer?.model ?? "-"} traceId=${search.traceId}`,
);
if (search.answerStatus === "not-asked") fail("no answer was asked for");

const trace = await until(
  `trace ${search.traceId} with a model call in Tempo`,
  async () => {
    const r = await fetch(`${TEMPO}/api/traces/${search.traceId}`);
    if (r.status !== 200) return undefined;
    const t = await r.json();
    return spansOf(t).some((s) => "gen_ai.provider.name" in s.attributes)
      ? t
      : undefined;
  },
);
const spans = spansOf(trace).map((s) => ({
  ...s,
  spanId: hex(s.spanId),
  parentSpanId: hex(s.parentSpanId),
}));
if (out) writeFileSync(out, JSON.stringify(trace, null, 1));

const calls = spans.filter((s) => "gen_ai.provider.name" in s.attributes);
for (const call of calls) {
  const missing = MODEL_CALL.filter((k) => !(k in call.attributes));
  if (missing.length) fail(`${call.name} lacks ${missing.join(", ")}`);
  if (typeof call.attributes["pokedex.fallback"] !== "boolean")
    fail(`${call.name}: pokedex.fallback is not a boolean`);
  if (call.status !== 2 && USAGE.some((k) => !(k in call.attributes)))
    fail(`${call.name} answered but has no token counts`);
  console.log(
    `model call: ${call.service} "${call.name}" ${JSON.stringify(Object.fromEntries([...MODEL_CALL, ...USAGE].map((k) => [k, call.attributes[k]])))}`,
  );
}
const gateway = spans.find((s) => s.service === "pokedex-api");
if (!gateway)
  fail("no pokedex-api span in the trace: the gateway did not export");
const ids = new Set(spans.map((s) => s.spanId));
const roots = spans.filter((s) => !s.parentSpanId || !ids.has(s.parentSpanId));
console.log(
  `trace: ${spans.length} spans from ${[...new Set(spans.map((s) => s.service))].join(", ")}; root "${roots.map((r) => r.name).join('", "')}"`,
);
if (roots.length !== 1 || roots[0] !== gateway)
  fail("the gateway span is not the single root of the trace");

const sum = (key) => calls.reduce((n, c) => n + (c.attributes[key] ?? 0), 0);
const expected = {
  calls: calls.length,
  "input tokens": sum(USAGE[0]),
  "output tokens": sum(USAGE[1]),
};
let rise;
const counted = async () => {
  const now = await counters();
  rise = Object.fromEntries(
    Object.keys(expected).map((k) => [k, now[k] - before[k]]),
  );
  return Object.keys(expected).every((k) => rise[k] === expected[k]);
};
for (const end = Date.now() + 90_000; !(await counted()); await sleep(2000))
  if (Date.now() > end)
    fail(
      `Prometheus rose by ${JSON.stringify(rise)}, the trace has ${JSON.stringify(expected)} (is something else asking?)`,
    );
console.log(
  `metrics: Prometheus rose by ${JSON.stringify(rise)}, as in the trace`,
);
console.log("PASS");
