// The service level objectives docs/slo.md explains, as data. The load
// generator checks a run against them; change a number here and in the doc together.

export const SLOS = {
  // Served from a warm cache or one upstream read; the page size the app asks for.
  list: { p95Ms: 150, p99Ms: 400 },
  // One request to the search service; its own timeout is SEARCH_TIMEOUT_MS = 2000.
  search: { p95Ms: 300, p99Ms: 1000 },
  // Share of answered requests that failed (5xx, GraphQL errors, timeouts); 99.5% good.
  maxErrorRate: 0.005,
  // Overload: a refusal must be fast and nothing may fail while the gateway sheds load.
  shed: { p95Ms: 100 }
};

/**
 * Check a summary (stats.summarize) against SLOS.
 * mode "paced": a client inside its rate limit; mode "overload": a client far over it.
 * Returns [{ name, target, actual, pass }].
 */
export function evaluate(summary, mode) {
  const checks = [];
  const add = (name, target, actual, pass) => checks.push({ name, target, actual, pass });
  const { overall, byOp } = summary;

  if (mode === "paced") {
    for (const op of ["list", "search"]) {
      const l = byOp[op]?.latencyOk;
      if (!l || l.n === 0) {
        add(`${op} p95`, `<= ${SLOS[op].p95Ms} ms`, "no samples", false);
        continue;
      }
      add(`${op} p95`, `<= ${SLOS[op].p95Ms} ms`, `${l.p95} ms`, l.p95 <= SLOS[op].p95Ms);
      add(`${op} p99`, `<= ${SLOS[op].p99Ms} ms`, `${l.p99} ms`, l.p99 <= SLOS[op].p99Ms);
    }
    const rate = overall.errorRate;
    add("error rate", `<= ${SLOS.maxErrorRate * 100}%`, rate === null ? "no samples" : `${(rate * 100).toFixed(2)}%`, rate !== null && rate <= SLOS.maxErrorRate);
    add("refused inside the limit", "0 requests", `${overall.limited} requests`, overall.limited === 0);
  } else if (mode === "overload") {
    add("failed requests while shedding", "0 requests", `${overall.failed} requests`, overall.failed === 0);
    add("requests refused", ">= 1 request", `${overall.limited} requests`, overall.limited >= 1);
    const l = overall.latencyLimited;
    add("refusal p95", `<= ${SLOS.shed.p95Ms} ms`, l.n === 0 ? "no samples" : `${l.p95} ms`, l.n > 0 && l.p95 <= SLOS.shed.p95Ms);
  } else {
    throw new Error(`unknown mode "${mode}"`);
  }
  return checks;
}
