/**
 * Puts two Compare benchmark results side by side (from compare.bench.cjs),
 * e.g. the local feature (P12) against the same feature as a remote (P13).
 *
 *   node bench/compare-diff.cjs local.json remote.json [--out diff.md]
 *
 * Refuses (exit 1) when the two were not measured under the same conditions:
 * runs, warm-up, order, viewport, throttling, cache, browser and Node must
 * match, no run may have leaked a request, and every script must have been
 * sized (cross-origin files need Timing-Allow-Origin). Origins and the feature-script
 * pattern may differ; that is the point of the comparison.
 *
 * A difference counts only when the two spreads (min..max over the runs) do
 * not overlap; otherwise it is reported as within noise. Results measured in
 * separate sessions, rather than interleaved in one, are flagged.
 */
const fs = require('fs');

/** Settings that must be identical for the numbers to be comparable. */
const SAME = ['runs', 'warmup', 'order', 'viewport', 'throttling', 'cache', 'browser', 'node'];

/** Medians compared, in report order; lower is better for all of them. */
const METRICS = [
  ['tableReadyMs', 'Deep link: table ready', 'ms'],
  ['featureScriptMs', 'Deep link: feature script loaded', 'ms'],
  ['fcp', 'Deep link: FCP', 'ms'],
  ['lcp', 'Deep link: LCP', 'ms'],
  ['cls', 'Deep link: CLS', ''],
  ['openMs', 'Explore → Compare usable', 'ms'],
  ['addMs', 'Add a creature → total shown', 'ms'],
  ['routeJsBytes', 'Deep link: JS transferred', 'B'],
  ['featureEncoded', 'Feature script(s) transferred', 'B']
];

const medianOf = (result, key) => (key === 'featureEncoded' ? result.median.featureBytes?.encoded : result.median[key]);

/** min..max over the runs; bytes of the feature script are the same in every run. */
const spreadOf = (result, key) => {
  if (key === 'featureEncoded') {
    const value = medianOf(result, key);
    return typeof value === 'number' ? { min: value, max: value } : null;
  }
  return (result.spread && result.spread[key]) || null;
};

/** 'same', 'lower', 'higher' (b against a), or 'within noise' when the spreads overlap. */
const verdict = (sa, sb) => {
  if (!sa || !sb) return 'n/a';
  if (sa.min === sa.max && sb.min === sb.max && sa.min === sb.min) return 'same';
  if (sb.max < sa.min) return 'lower';
  if (sb.min > sa.max) return 'higher';
  return 'within noise';
};

/** Both results come from one interleaved session that measured both labels. */
const interleaved = (a, b) =>
  [a, b].every(
    (r) =>
      Array.isArray(r.settings.measuredWith) &&
      r.settings.measuredWith.includes(a.label) &&
      r.settings.measuredWith.includes(b.label)
  );

/** Settings that differ, as "key: a ≠ b". */
const mismatches = (a, b) =>
  SAME.filter((key) => JSON.stringify(a.settings[key]) !== JSON.stringify(b.settings[key])).map(
    (key) => `${key}: ${JSON.stringify(a.settings[key])} ≠ ${JSON.stringify(b.settings[key])}`
  );

/** One row per metric: both medians, the difference and the change in percent (null when not computable). */
const diffRows = (a, b) =>
  METRICS.map(([key, label, unit]) => {
    const x = medianOf(a, key);
    const y = medianOf(b, key);
    const known = typeof x === 'number' && typeof y === 'number';
    const delta = known ? +(y - x).toFixed(4) : null;
    const sa = spreadOf(a, key);
    const sb = spreadOf(b, key);
    return {
      key,
      label,
      unit,
      a: x ?? null,
      b: y ?? null,
      delta,
      percent: known && x !== 0 ? +((100 * (y - x)) / x).toFixed(1) : null,
      spreadA: sa,
      spreadB: sb,
      verdict: verdict(sa, sb)
    };
  });

/** Leaked requests in any run: a result with leaks is not a fair measurement. */
const leaks = (result) => result.runs.flatMap((run) => run.leaked || []);

/** Scripts whose size could not be measured in any run (bytes would be undercounted). */
const unsized = (result) => [...new Set(result.runs.flatMap((run) => run.unsized || []))];

const fmt = (value, unit) => (value === null ? 'n/a' : unit ? `${value} ${unit}` : String(value));
const range = (s, unit) => (s ? (s.min === s.max ? fmt(s.min, unit) : `${s.min}–${fmt(s.max, unit)}`) : 'n/a');
const sign = (value) => (value === null ? 'n/a' : value > 0 ? `+${value}` : String(value));

const toMarkdown = (a, b) => {
  const rows = diffRows(a, b);
  return [
    `Compare benchmark: ${a.label} vs ${b.label} (median of ${a.settings.runs} runs; lower is better)`,
    '',
    `Settings: ${SAME.map((key) => `${key} ${a.settings[key]}`).join(', ')}`,
    `Origins: ${a.label} ${a.settings.origin}, ${b.label} ${b.settings.origin}`,
    interleaved(a, b)
      ? 'Measured together, interleaved in one session.'
      : '⚠ Measured in separate sessions: machine drift is not cancelled out; prefer one run with both --target values.',
    '',
    `| Metric | ${a.label} | ${b.label} | Δ | Δ % | ${a.label} spread | ${b.label} spread | ${b.label} is |`,
    '|---|---:|---:|---:|---:|---:|---:|---|',
    ...rows.map(
      (r) =>
        `| ${r.label} | ${fmt(r.a, r.unit)} | ${fmt(r.b, r.unit)} | ${sign(r.delta)} | ${r.percent === null ? 'n/a' : `${sign(r.percent)} %`} | ${range(r.spreadA, r.unit)} | ${range(r.spreadB, r.unit)} | ${r.verdict} |`
    ),
    ''
  ].join('\n');
};

module.exports = { SAME, METRICS, mismatches, diffRows, leaks, unsized, verdict, interleaved, toMarkdown };

if (require.main === module) {
  const files = process.argv.slice(2).filter((arg, i, all) => !arg.startsWith('--') && all[i - 1] !== '--out');
  const outIndex = process.argv.indexOf('--out');
  if (files.length !== 2) {
    process.stderr.write('usage: node bench/compare-diff.cjs a.json b.json [--out diff.md]\n');
    process.exit(2);
  }
  const [a, b] = files.map((file) => JSON.parse(fs.readFileSync(file, 'utf8')));
  const problems = [
    ...mismatches(a, b).map((m) => `settings differ, ${m}`),
    ...[a, b].flatMap((result) => leaks(result).map((url) => `${result.label} leaked a request to ${url}`)),
    ...[a, b].flatMap((result) =>
      unsized(result).map((url) => `${result.label} could not size ${url} (serve it with Timing-Allow-Origin)`)
    )
  ];
  if (problems.length) {
    process.stderr.write(`Not comparable:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`);
    process.exit(1);
  }
  const markdown = toMarkdown(a, b);
  if (outIndex > 0) fs.writeFileSync(process.argv[outIndex + 1], markdown);
  process.stdout.write(markdown);
}
