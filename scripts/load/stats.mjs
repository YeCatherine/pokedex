// Pure helpers for the load generator: percentiles, request classification,
// summaries. No I/O, so scripts/load/load.test.mjs can pin them.

/** Nearest-rank percentile (p in 0..100) of a list of numbers; null when empty. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

/**
 * What one response means for the SLOs.
 *   ok       HTTP 200 and no GraphQL errors
 *   limited  the gateway refused on purpose (per-client rate limit or read
 *            budget): correct behaviour, kept out of the error rate and out of
 *            the latency of served requests, reported on its own
 *   failed   anything else: 5xx, other 4xx, GraphQL errors, timeout, network
 *
 * `status` is the HTTP status (0 when there was none), `body` the parsed JSON
 * (or null), `error` the name of a network or timeout failure.
 */
export function classify({ status, body, error }) {
  if (error) return { kind: "failed", reason: error === "TimeoutError" ? "timeout" : "network" };
  if (status === 429) return { kind: "limited", reason: "http-429" };
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  if (status === 200 && errors.length === 0 && body && typeof body === "object" && body.data) {
    return { kind: "ok", reason: "ok" };
  }
  if (errors.some((e) => /read budget exceeded/i.test(String(e?.message)))) {
    return { kind: "limited", reason: "read-budget" };
  }
  if (errors.length > 0) {
    const code = errors[0]?.extensions?.code ?? "unknown";
    return { kind: "failed", reason: `graphql:${code}` };
  }
  if (status >= 500) return { kind: "failed", reason: "http-5xx" };
  if (status >= 400) return { kind: "failed", reason: "http-4xx" };
  return { kind: "failed", reason: "malformed-body" };
}

const round = (n) => (n === null ? null : Math.round(n * 10) / 10);

/** Latency summary (ms) of a list of numbers. */
export function latency(values) {
  if (values.length === 0) return { n: 0, min: null, p50: null, p95: null, p99: null, max: null, mean: null };
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    n: values.length,
    min: round(Math.min(...values)),
    p50: round(percentile(values, 50)),
    p95: round(percentile(values, 95)),
    p99: round(percentile(values, 99)),
    max: round(Math.max(...values)),
    mean: round(sum / values.length)
  };
}

/**
 * Summarise samples of { op, kind, reason, ms }: overall and per operation.
 * Latency is of ok responses; limited responses get their own latency.
 */
export function summarize(samples) {
  const group = (list) => {
    const ok = list.filter((s) => s.kind === "ok");
    const limited = list.filter((s) => s.kind === "limited");
    const failed = list.filter((s) => s.kind === "failed");
    const reasons = {};
    for (const s of [...limited, ...failed]) reasons[s.reason] = (reasons[s.reason] ?? 0) + 1;
    return {
      requests: list.length,
      ok: ok.length,
      limited: limited.length,
      failed: failed.length,
      // failed / (ok + failed): refusals the gateway chose to make are not errors
      errorRate: ok.length + failed.length === 0 ? null : failed.length / (ok.length + failed.length),
      reasons,
      latencyOk: latency(ok.map((s) => s.ms)),
      latencyLimited: latency(limited.map((s) => s.ms))
    };
  };
  const ops = [...new Set(samples.map((s) => s.op))].sort();
  return { overall: group(samples), byOp: Object.fromEntries(ops.map((op) => [op, group(samples.filter((s) => s.op === op))])) };
}
