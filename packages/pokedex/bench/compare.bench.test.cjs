// Run with: pnpm test:bench
const test = require('node:test');
const assert = require('node:assert/strict');
const { median, parseArgs, roundOrder, summarise, targetsFrom } = require('./compare.bench.cjs');

test('targets: label, origin, extra allowed origins and a feature pattern per target', () => {
  const args = parseArgs([
    '--target',
    'local=http://127.0.0.1:5208',
    '--target',
    'remote=http://127.0.0.1:5209',
    '--allow',
    'remote=http://127.0.0.1:5205',
    '--chunk',
    'remote=/remoteEntry\\.js$',
    '--runs',
    '7'
  ]);
  assert.deepEqual(targetsFrom(args), [
    {
      label: 'local',
      origin: 'http://127.0.0.1:5208',
      allowed: ['http://127.0.0.1:5208'],
      chunk: '/assets/compare-[^/]+\\.js$'
    },
    {
      label: 'remote',
      origin: 'http://127.0.0.1:5209',
      allowed: ['http://127.0.0.1:5209', 'http://127.0.0.1:5205'],
      chunk: '/remoteEntry\\.js$'
    }
  ]);
  assert.deepEqual(args.runs, ['7']);
  assert.throws(() => targetsFrom(parseArgs(['--target', 'local=127.0.0.1:5208'])), /label=http/);
  assert.throws(() => targetsFrom(parseArgs(['--target', 'local=http://127.0.0.1:5208/pokedex'])), /label=http/);
});

test('every target goes first in turn, so order effects even out', () => {
  const targets = ['a', 'b', 'c'];
  assert.deepEqual(
    [0, 1, 2, 3].map((round) => roundOrder(targets, round).join('')),
    ['abc', 'bca', 'cab', 'abc']
  );
  assert.deepEqual(roundOrder(['only'], 5), ['only']);
});

test('median of odd and even counts, ignoring missing values', () => {
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([null, 2, undefined]), 2);
  assert.equal(median([]), null);
  // A constant metric keeps its value (an earlier version reported CLS 0.0211 x5 as 0).
  assert.equal(median([0.0211, 0.0211, 0.0211]), 0.0211);
});

test('summary: median and min..max per metric', () => {
  const runs = [
    { tableReadyMs: 70, cls: 0.02, featureBytes: { encoded: 1 } },
    { tableReadyMs: 150, cls: 0.02 },
    { tableReadyMs: 90, cls: 0.02 }
  ];
  const { median: m, spread } = summarise(runs);
  assert.equal(m.tableReadyMs, 90);
  assert.deepEqual(spread.tableReadyMs, { min: 70, max: 150 });
  assert.deepEqual(spread.cls, { min: 0.02, max: 0.02 });
  assert.equal(spread.addMs, null);
  assert.deepEqual(m.featureBytes, { encoded: 1 });
});
