// Run: node --test scripts/load/load.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, latency, percentile, summarize } from "./stats.mjs";
import { SLOS, evaluate } from "./slos.mjs";

test("percentile is nearest-rank", () => {
  const v = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(v, 50), 50);
  assert.equal(percentile(v, 95), 95);
  assert.equal(percentile(v, 99), 99);
  assert.equal(percentile(v, 100), 100);
  assert.equal(percentile([7], 99), 7);
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([3, 1, 2], 50), 2);
});

test("classify separates served, refused and failed", () => {
  const data = { data: { search: { hits: [] } } };
  assert.deepEqual(classify({ status: 200, body: data }), { kind: "ok", reason: "ok" });
  assert.equal(classify({ status: 429, body: null }).kind, "limited");
  const budget = { errors: [{ message: "Read budget exceeded: this query can cost up to 20 upstream reads." }] };
  assert.deepEqual(classify({ status: 200, body: budget }), { kind: "limited", reason: "read-budget" });
  const search = { data: null, errors: [{ message: "x", extensions: { code: "SEARCH_TIMEOUT" } }] };
  assert.deepEqual(classify({ status: 200, body: search }), { kind: "failed", reason: "graphql:SEARCH_TIMEOUT" });
  // partial data with errors is still a failure
  assert.equal(classify({ status: 200, body: { data: {}, errors: [{ message: "x" }] } }).kind, "failed");
  assert.equal(classify({ status: 502, body: null }).reason, "http-5xx");
  assert.equal(classify({ status: 400, body: null }).reason, "http-4xx");
  assert.equal(classify({ status: 200, body: null }).reason, "malformed-body");
  assert.equal(classify({ status: 0, body: null, error: "TimeoutError" }).reason, "timeout");
  assert.equal(classify({ status: 0, body: null, error: "TypeError" }).reason, "network");
});

test("latency of an empty list is all null", () => {
  assert.equal(latency([]).p95, null);
  assert.equal(latency([10, 20, 30]).mean, 20);
});

const sample = (op, kind, ms, reason = kind) => ({ op, kind, reason, ms });

test("refusals are not errors and not served latency", () => {
  const s = summarize([sample("list", "ok", 10), sample("list", "limited", 1, "http-429"), sample("list", "failed", 500, "http-5xx")]);
  assert.equal(s.overall.requests, 3);
  assert.equal(s.overall.errorRate, 0.5);
  assert.equal(s.byOp.list.latencyOk.n, 1);
  assert.equal(s.byOp.list.latencyLimited.p95, 1);
  assert.deepEqual(s.overall.reasons, { "http-429": 1, "http-5xx": 1 });
});

const fast = () => [
  ...Array.from({ length: 100 }, () => sample("list", "ok", 20)),
  ...Array.from({ length: 100 }, () => sample("search", "ok", 40))
];

test("paced run passes inside the objectives and fails a slow tail", () => {
  assert.ok(evaluate(summarize(fast()), "paced").every((c) => c.pass));
  const slow = [...fast(), ...Array.from({ length: 10 }, () => sample("search", "ok", SLOS.search.p95Ms + 1))];
  const checks = evaluate(summarize(slow), "paced");
  assert.equal(checks.find((c) => c.name === "search p95").pass, false);
  assert.equal(checks.find((c) => c.name === "list p95").pass, true);
});

test("paced run fails above 0.5% errors and on any refusal", () => {
  const withError = [...fast(), sample("list", "failed", 30, "http-5xx"), sample("list", "failed", 30, "http-5xx")];
  assert.equal(evaluate(summarize(withError), "paced").find((c) => c.name === "error rate").pass, false);
  const withRefusal = [...fast(), sample("list", "limited", 2, "http-429")];
  assert.equal(evaluate(summarize(withRefusal), "paced").find((c) => c.name === "refused inside the limit").pass, false);
});

test("a paced run with no samples fails instead of passing", () => {
  assert.ok(evaluate(summarize([]), "paced").some((c) => !c.pass));
});

test("overload run needs fast refusals and zero failures", () => {
  const good = [sample("list", "ok", 20), ...Array.from({ length: 20 }, () => sample("list", "limited", 5, "http-429"))];
  assert.ok(evaluate(summarize(good), "overload").every((c) => c.pass));
  const bad = [...good, sample("list", "failed", 900, "http-5xx")];
  assert.equal(evaluate(summarize(bad), "overload").find((c) => c.name.startsWith("failed")).pass, false);
  const noRefusals = [sample("list", "ok", 20)];
  assert.equal(evaluate(summarize(noRefusals), "overload").find((c) => c.name === "requests refused").pass, false);
});

test("unknown mode throws", () => {
  assert.throws(() => evaluate(summarize([]), "nope"));
});
