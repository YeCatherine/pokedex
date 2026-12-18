// Run with: yarn test:bench
const test = require('node:test');
const assert = require('node:assert/strict');
const { diffRows, interleaved, leaks, mismatches, toMarkdown, unsized, verdict } = require('./compare-diff.cjs');

const SPREAD = { min: 90, max: 110 };
const result = (label, overrides = {}, median = {}, spread = {}) => ({
  label,
  settings: {
    origin: `http://${label}`,
    runs: 5,
    warmup: 1,
    order: 'interleaved, rotated each round',
    viewport: '1440x900@1',
    throttling: 'none',
    cache: 'cold',
    browser: '125',
    node: 'v24.14.1',
    measuredWith: ['local', 'remote'],
    ...overrides
  },
  runs: [{ leaked: [] }],
  median: {
    tableReadyMs: 100,
    featureScriptMs: 20,
    fcp: 50,
    lcp: 50,
    cls: 0.02,
    openMs: 80,
    addMs: 20,
    routeJsBytes: 200000,
    featureBytes: { encoded: 5000 },
    ...median
  },
  spread: { tableReadyMs: SPREAD, featureScriptMs: { min: 18, max: 22 }, cls: { min: 0.02, max: 0.02 }, ...spread }
});

test('same conditions: nothing differs, and deltas are remote minus local', () => {
  const local = result('local');
  const remote = result(
    'remote',
    { origin: 'http://elsewhere' },
    { tableReadyMs: 150, featureBytes: { encoded: 6000 } }
  );
  assert.deepEqual(mismatches(local, remote), []);
  const rows = Object.fromEntries(diffRows(local, remote).map((r) => [r.key, r]));
  assert.deepEqual([rows.tableReadyMs.delta, rows.tableReadyMs.percent], [50, 50]);
  assert.deepEqual(
    [rows.featureEncoded.a, rows.featureEncoded.b, rows.featureEncoded.delta, rows.featureEncoded.verdict],
    [5000, 6000, 1000, 'higher']
  );
  assert.equal(rows.fcp.delta, 0);
  assert.equal(rows.cls.verdict, 'same');
});

test('different measurement conditions are reported, origin is not', () => {
  const problems = mismatches(
    result('local'),
    result('remote', { origin: 'http://x', runs: 3, browser: '126', warmup: 0 })
  );
  assert.deepEqual(problems, ['runs: 5 ≠ 3', 'warmup: 1 ≠ 0', 'browser: "125" ≠ "126"']);
});

test('a difference counts only when the spreads do not overlap', () => {
  assert.equal(verdict({ min: 90, max: 110 }, { min: 105, max: 140 }), 'within noise');
  assert.equal(verdict({ min: 90, max: 110 }, { min: 80, max: 95 }), 'within noise');
  assert.equal(verdict({ min: 90, max: 110 }, { min: 111, max: 140 }), 'higher');
  assert.equal(verdict({ min: 90, max: 110 }, { min: 60, max: 89 }), 'lower');
  assert.equal(verdict({ min: 7, max: 7 }, { min: 7, max: 7 }), 'same');
  assert.equal(verdict(null, { min: 1, max: 2 }), 'n/a');
  const rows = Object.fromEntries(
    diffRows(result('local'), result('remote', {}, { tableReadyMs: 104 }, { tableReadyMs: { min: 95, max: 130 } })).map(
      (r) => [r.key, r]
    )
  );
  assert.equal(rows.tableReadyMs.verdict, 'within noise');
});

test('a missing metric or a zero baseline gives n/a, not NaN or Infinity', () => {
  const rows = Object.fromEntries(
    diffRows(result('a', {}, { featureScriptMs: null, cls: 0 }), result('b', {}, { cls: 0.01 })).map((r) => [r.key, r])
  );
  assert.deepEqual([rows.featureScriptMs.delta, rows.featureScriptMs.percent], [null, null]);
  assert.deepEqual([rows.cls.delta, rows.cls.percent], [0.01, null]);
  const markdown = toMarkdown(result('a', {}, { featureScriptMs: null }), result('b'));
  assert.match(markdown, /\| Deep link: feature script loaded \| n\/a \| 20 ms \| n\/a \| n\/a \|/);
  assert.doesNotMatch(markdown, /NaN|Infinity/);
});

test('results from separate sessions are flagged', () => {
  assert.equal(interleaved(result('local'), result('remote')), true);
  const separate = [result('local', { measuredWith: ['local'] }), result('remote', { measuredWith: ['remote'] })];
  assert.equal(interleaved(...separate), false);
  assert.match(toMarkdown(...separate), /Measured in separate sessions/);
  assert.match(toMarkdown(result('local'), result('remote')), /interleaved in one session/);
});

test('scripts that could not be sized are listed once', () => {
  const remote = result('remote');
  remote.runs = [
    { unsized: ['http://r/remoteEntry.js'] },
    { unsized: ['http://r/remoteEntry.js', 'http://r/a.js'] },
    {}
  ];
  assert.deepEqual(unsized(remote), ['http://r/remoteEntry.js', 'http://r/a.js']);
  assert.deepEqual(unsized(result('local')), []);
});

test('leaked requests in any run are listed', () => {
  const leaky = result('remote');
  leaky.runs = [{ leaked: [] }, { leaked: ['https://cdn.example/x.js'] }];
  assert.deepEqual(leaks(leaky), ['https://cdn.example/x.js']);
});
