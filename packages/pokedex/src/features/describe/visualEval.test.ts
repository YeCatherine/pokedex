/**
 * Eval gate for the fuzzy tier of "describe it" over the fixture catalogue:
 * services/search/evals/visual_queries.jsonl (hand-written, plus template,
 * typo and description-fragment variants generated from the fixture
 * features). Recall must not drop below the thresholds below; the numbers
 * are written to evals/results by the Python side and the README.
 */
import { describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createVisualSearch, VisualEntry } from '@pokedex/core';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fixtures = require('../../../e2e/fixtures/creatures.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { entryFrom } = require('../../../scripts/visualIndex.cjs');

const QUERIES = path.resolve(__dirname, '../../../../../services/search/evals/visual_queries.jsonl');

const entries: VisualEntry[] = fixtures.CREATURES.map(([, name]: [number, string]) =>
  entryFrom(fixtures.species(name), fixtures.pokemon(name))
);
const cases: Array<{ q: string; expected: string; source: string }> = fs
  .readFileSync(QUERIES, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

const recall = (subset: typeof cases, k: number) => {
  const search = createVisualSearch(entries);
  const ok = subset.filter((c) => search(c.q, k).some((h) => h.entry.name === c.expected));
  return ok.length / subset.length;
};

describe('describe-it fuzzy tier, fixture evals', () => {
  test('has 100+ cases and every expected creature exists', () => {
    expect(cases.length).toBeGreaterThanOrEqual(100);
    const names = new Set(entries.map((e) => e.name));
    expect(cases.filter((c) => !names.has(c.expected))).toEqual([]);
  });

  test('recall@1 and recall@5 stay above the gate', () => {
    const report = Object.fromEntries(
      ['hand', 'template', 'typo', 'fragment', 'all'].map((source) => {
        const subset = source === 'all' ? cases : cases.filter((c) => c.source === source);
        return [source, { n: subset.length, r1: recall(subset, 1), r5: recall(subset, 5) }];
      })
    );
    console.info(JSON.stringify(report));
    expect(report.all.r5).toBeGreaterThanOrEqual(0.9);
    expect(report.hand.r5).toBeGreaterThanOrEqual(0.85);
    expect(report.all.r1).toBeGreaterThanOrEqual(0.7);
  });
});

// The committed real index (all 1025 species, PokeAPI structured fields and
// types) against questions with the species a person would accept:
// services/search/evals/visual_real.jsonl. Before types were in the index,
// word match found 19 of 26 and "lightning mouse-like creature" no mouse.
describe('describe-it fuzzy tier, real catalogue', () => {
  const REAL = path.resolve(__dirname, '../../../../../services/search/evals/visual_real.jsonl');
  const INDEX = path.resolve(__dirname, '../../../public/visual-index.json');
  const real: VisualEntry[] = JSON.parse(fs.readFileSync(INDEX, 'utf8')).entries;
  const questions: Array<{ q: string; accept: string[] }> = fs
    .readFileSync(REAL, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const search = createVisualSearch(real);

  test('"lightning mouse-like creature" puts an electric mouse first', () => {
    expect(['pikachu', 'raichu', 'pichu', 'pawmi']).toContain(
      search('lightning mouse-like creature', 1)[0]?.entry.name
    );
  });

  test('recall@5 stays at 24 of 26 or better', () => {
    const found = questions.filter((c) => search(c.q, 5).some((h) => c.accept.includes(h.entry.name)));
    expect(questions).toHaveLength(26);
    expect(found.length).toBeGreaterThanOrEqual(24);
  });
});
