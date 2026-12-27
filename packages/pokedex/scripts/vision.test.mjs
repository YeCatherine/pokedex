/** Unit tests for the Camera page's evaluation scripts (statistics and the synthetic card set). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { percentile, wilson } from './clip-common.mjs';
import { CARD_SETS, LANGUAGES, cardHtml, cardSpecs } from './card-render.mjs';
import { scoreCards } from './card-score.mjs';

test('wilson gives the 95% score interval, and stays inside 0..1 at the edges', () => {
  const [lo, hi] = wilson(50, 100);
  assert.ok(Math.abs(lo - 0.4038) < 1e-3 && Math.abs(hi - 0.5962) < 1e-3, `${lo} ${hi}`);
  assert.equal(wilson(0, 20)[0], 0);
  assert.equal(wilson(20, 20)[1], 1);
  assert.ok(wilson(0, 20)[1] > 0.1);
  assert.deepEqual(wilson(0, 0), [0, 0]);
});

test('percentile is the nearest rank', () => {
  const hundred = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.equal(percentile(hundred, 50), 50);
  assert.equal(percentile(hundred, 95), 95);
  assert.equal(percentile([7], 95), 7);
  assert.ok(Number.isNaN(percentile([], 50)));
});

test('the card set is the same on every run, and different for another seed', () => {
  assert.deepEqual(cardSpecs('eval'), cardSpecs('eval'));
  const other = cardSpecs('eval', { seed: CARD_SETS.eval.seed + 1 });
  assert.notDeepEqual(
    cardSpecs('eval').map((c) => c.speciesId),
    other.map((c) => c.speciesId)
  );
});

test('the evaluation set has 200+ cards, as many in every language', () => {
  const specs = cardSpecs('eval');
  assert.ok(specs.length >= 200, String(specs.length));
  assert.equal(LANGUAGES.length, 8);
  for (const language of LANGUAGES) {
    assert.equal(specs.filter((c) => c.language === language).length, CARD_SETS.eval.perLanguage, language);
  }
  assert.equal(new Set(specs.map((c) => c.id)).size, specs.length);
});

test('no species is in both the tuning set and the evaluation set', () => {
  const tuned = new Set(cardSpecs('tune').map((c) => c.speciesId));
  assert.ok(tuned.size > 0);
  assert.deepEqual(
    cardSpecs('eval').filter((c) => tuned.has(c.speciesId)),
    []
  );
});

test('a card prints its name, HP and number, and varies in font, blur, glare, tilt and turn', () => {
  const specs = cardSpecs('eval');
  const html = cardHtml(specs[0]);
  for (const text of [specs[0].name, String(specs[0].hp), String(specs[0].speciesId).padStart(4, '0')]) {
    assert.ok(html.includes(text), text);
  }
  for (const key of ['font', 'blur', 'glare', 'tiltX', 'tiltY', 'turn']) {
    assert.ok(new Set(specs.map((c) => c[key])).size > 1, key);
  }
});

test('scoring separates right, not sure and wrong answers', () => {
  const card = (speciesId, status, species) => ({ speciesId, language: 'en', status, species, ms: 10 });
  const s = scoreCards([
    card(25, 'match', [25, 26]),
    card(25, 'match', [26, 25]),
    card(25, 'unsure', [25]),
    card(25, 'unsure', [1, 2, 25]),
    card(25, 'none', [])
  ]);
  assert.equal(s.n, 5);
  // Ranking, whatever the status.
  assert.equal(s.top1, 2);
  assert.equal(s.top3, 4);
  // What the person is told.
  assert.equal(s.right, 1);
  assert.equal(s.wrong, 1);
  assert.equal(s.notSure, 3);
});
