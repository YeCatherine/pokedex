#!/usr/bin/env node
/**
 * Writes data/creatures.json, the search corpus, from the app's offline
 * fixture catalogue (packages/pokedex/e2e/fixtures/creatures.js): every
 * creature there is original, so the service needs no outside data.
 * Run again after the fixture changes: node scripts/export-corpus.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const fixtures = require('../../../packages/pokedex/e2e/fixtures/creatures.js');

const STAT_NAMES = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'];

const chainLinks = new Map();
for (const c of fixtures.CREATURES) {
  if (chainLinks.has(c[4])) continue;
  const walk = (link, parent) => {
    const detail = link.evolution_details[0];
    chainLinks.set(link.species.name, {
      evolvesFrom: parent,
      evolvesTo: link.evolves_to.map((l) => l.species.name),
      trigger: detail ? detail.trigger.name : null,
      item: detail && detail.item ? detail.item.name : null,
      minLevel: detail ? detail.min_level : null
    });
    link.evolves_to.forEach((l) => walk(l, link.species.name));
  };
  walk(fixtures.evolutionChain(c[4]).chain, null);
  chainLinks.set(c[4], true);
}

const creatures = fixtures.CREATURES.map(([id, name, display]) => {
  const p = fixtures.pokemon(name);
  const evo = chainLinks.get(name);
  return {
    id,
    name,
    displayName: display,
    types: p.types.map((t) => t.type.name),
    abilities: p.abilities.map((a) => a.ability.name),
    moves: p.moves.map((m) => {
      const move = fixtures.move(m.move.name);
      return { name: move.name, power: move.power, type: move.type.name, damageClass: move.damage_class.name, effect: move.effect_entries[0].effect };
    }),
    stats: Object.fromEntries(p.stats.map((s, i) => [STAT_NAMES[i], s.base_stat])),
    height: p.height,
    weight: p.weight,
    evolvesFrom: evo.evolvesFrom,
    evolvesTo: evo.evolvesTo,
    evolution: evo.evolvesFrom ? { trigger: evo.trigger, item: evo.item, minLevel: evo.minLevel } : null
  };
});

const out = path.join(__dirname, '..', 'data', 'creatures.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(creatures, null, 1) + '\n');
console.log(`wrote ${creatures.length} creatures to ${path.relative(process.cwd(), out)}`);
