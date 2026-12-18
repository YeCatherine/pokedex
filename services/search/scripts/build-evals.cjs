#!/usr/bin/env node
/**
 * Writes evals/queries.jsonl: search questions with the creatures that must
 * come back. The expected answers are computed here, in plain JavaScript
 * from data/creatures.json, independently of the Python service, so the
 * service cannot grade itself. Phrasings are written by hand per kind.
 * Run: node scripts/build-evals.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

const data = require('../data/creatures.json');
const byName = Object.fromEntries(data.map((c) => [c.name, c]));
const cases = [];
const add = (kind, q, relevant) => {
  if (!relevant.length) throw new Error(`no answer for ${q}`);
  cases.push({ id: `${kind}-${cases.filter((c) => c.kind === kind).length + 1}`, kind, q, relevant });
};
const withType = (...types) => data.filter((c) => types.every((t) => c.types.includes(t))).map((c) => c.name);
const knows = (move) => data.filter((c) => c.moves.some((m) => m.name === move)).map((c) => c.name);
const top = (key) => {
  const value = (c) => (key in c.stats ? c.stats[key] : c[key]);
  const best = Math.max(...data.map(value));
  return data.filter((c) => value(c) === best).map((c) => c.name);
};

// 1. Exact names (30) and 2. misspelled names (30).
for (const c of data) add('name', c.displayName, [c.name]);
for (const [i, c] of data.entries()) {
  const n = c.name;
  const typo = i % 2 === 0 ? n.slice(0, 2) + n[3] + n[2] + n.slice(4) : n.slice(0, n.length - 2) + n[n.length - 1];
  add('typo', typo, [c.name]);
}
// 3. Types in the catalogue's words and in everyday words.
const everyday = { forest: 'grass', earth: 'rock', ember: 'fire', air: 'flying', water: 'sea', cloud: 'misty', crystal: 'ice', spark: 'electric', shade: 'ghost' };
for (const [type, word] of Object.entries(everyday)) {
  add('type', `${type} type creatures`, withType(type));
  add('type', `show me ${word} creatures`, withType(type));
}
// 4. Two types at once.
const pairs = new Set(data.filter((c) => c.types.length === 2).map((c) => c.types.join('+')));
for (const pair of pairs) {
  const [a, b] = pair.split('+');
  add('two-types', `${a} and ${b}`, withType(a, b));
}
// 5. Moves by name, and by what they do (paraphrased effects).
// Effects in the catalogue's own words, then paraphrased with words it never uses.
const effects = {
  'leaf-pounce': ['pounces from cover with leaves', 'a leafy ambush'],
  'stone-stomp': ['stomps so loose stones fly', 'an earthquake stomp'],
  'ember-dust': ['scatters glowing dust that singes', 'an attack that leaves the target burned'],
  'gust-flick': ['flicks a sharp gust of wind', 'a breezy slash'],
  'tide-slap': ['slaps with a heavy wave', 'hits with a big wall of water'],
  'mist-veil': ['wraps itself in a veil of mist', 'makes itself harder to hit'],
  'prism-shard': ['fires a shard that splits light into colours', 'a rainbow beam'],
  'static-jolt': ['releases a jolt of static that stuns', 'zaps and paralyses the target'],
  'dusk-step': ['strikes from the shadows', 'a sneak attack out of the dark']
};
for (const [move, [own, paraphrase]] of Object.entries(effects)) {
  add('move', `creatures that know ${move}`, knows(move));
  add('effect', `a move that ${own}`, knows(move));
  add('paraphrase', paraphrase, knows(move));
}
// 6. Evolution, both directions, and item evolutions.
for (const c of data) {
  if (c.evolvesTo.length) add('evolution', `what does ${c.name} evolve into`, c.evolvesTo);
  if (c.evolvesFrom) add('evolution', `what evolves into ${c.name}`, [c.evolvesFrom]);
}
add('evolution', 'creatures that evolve with an item', data.filter((c) => c.evolution && c.evolution.item).map((c) => c.name));
// 7. Superlatives.
add('superlative', 'the fastest creature', top('speed'));
add('superlative', 'strongest creature', top('attack'));
add('superlative', 'heaviest one', top('weight'));
add('superlative', 'the tallest creature', top('height'));
add('superlative', 'toughest creature', top('defense'));
// 8. A type and a quality together.
const HIGH = 75;
const quality = (type, stat) => data.filter((c) => c.types.includes(type) && c.stats[stat] >= HIGH).map((c) => c.name);
for (const [q, type, stat] of [
  ['fast water creatures', 'water', 'speed'],
  ['strong fire creatures', 'ember', 'attack'],
  ['fast flying creatures', 'air', 'speed'],
  ['tough rock creatures', 'earth', 'defense'],
  ['strong grass creatures', 'forest', 'attack'],
  ['fast electric creatures', 'spark', 'speed'],
  ['powerful ice creatures', 'crystal', 'attack']
]) {
  const answer = quality(type, stat);
  if (answer.length) add('composite', q, answer);
}

const out = path.join(__dirname, '..', 'evals', 'queries.jsonl');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, cases.map((c) => JSON.stringify(c)).join('\n') + '\n');
const kinds = {};
for (const c of cases) kinds[c.kind] = (kinds[c.kind] || 0) + 1;
console.log(`wrote ${cases.length} cases`, kinds);
