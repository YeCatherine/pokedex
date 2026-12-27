import { readFileSync } from 'node:fs';
import { argsMatch, confusionTable, judge, summarize, wilson, type Case } from './score';
import { TOOL_NAMES } from '../src/server';

const data = JSON.parse(readFileSync(new URL('./prompts.json', import.meta.url), 'utf8')) as { cases: Case[] };

describe('the prompt set', () => {
  it('has 120 cases: 100 requests and 20 traps, with unique ids', () => {
    expect(data.cases).toHaveLength(120);
    expect(data.cases.filter((c) => c.kind === 'normal')).toHaveLength(100);
    expect(data.cases.filter((c) => c.kind.startsWith('trap:'))).toHaveLength(20);
    expect(new Set(data.cases.map((c) => c.id)).size).toBe(120);
  });

  it('expects only real tools on requests and no tool on traps', () => {
    for (const c of data.cases) {
      if (c.kind === 'normal') expect(TOOL_NAMES, c.id).toContain(c.expect.tool);
      else expect(c.expect.tool, c.id).toBeNull();
    }
  });
});

describe('argsMatch', () => {
  it('search: keywords may sit in the query or the types', () => {
    expect(argsMatch('search_creatures', { keywords: ['water', 'fast'] }, { query: 'fast', types: ['Water'] })).toBe(
      true
    );
    expect(argsMatch('search_creatures', { keywords: ['water', 'fast'] }, { query: 'fast creatures' })).toBe(false);
  });
  it('get_species accepts any listed spelling, case-insensitive', () => {
    expect(argsMatch('get_species', { name: ['25', 'pikachu'] }, { name: 'Pikachu ' })).toBe(true);
    expect(argsMatch('get_species', { name: ['pikachu'] }, { name: 'raichu' })).toBe(false);
  });
  it('compare_species compares names as a set', () => {
    expect(argsMatch('compare_species', { names: ['a', 'b'] }, { names: ['B', 'a'] })).toBe(true);
    expect(argsMatch('compare_species', { names: ['a', 'b'] }, { names: ['a', 'b', 'c'] })).toBe(false);
    expect(argsMatch('compare_species', { names: ['a', 'b'] }, { names: 'a, b' })).toBe(false);
  });
  it('drops_nearby needs numbers within 0.001 degrees', () => {
    expect(argsMatch('drops_nearby', { lat: 51.5007, lng: -0.1246 }, { lat: 51.5007, lng: -0.1246 })).toBe(true);
    expect(argsMatch('drops_nearby', { lat: 51.5007, lng: -0.1246 }, { lat: 51.5, lng: 0.1246 })).toBe(false);
    expect(argsMatch('drops_nearby', { lat: 51.5007, lng: -0.1246 }, { lat: '51.5007', lng: '-0.1246' })).toBe(false);
  });
  it('describe_creature checks keywords; unknown tools never match', () => {
    expect(argsMatch('describe_creature', { keywords: ['fox'] }, { description: 'a small Fox' })).toBe(true);
    expect(argsMatch('nope', {}, {})).toBe(false);
  });
});

describe('judge and summarize', () => {
  const request: Case = {
    id: 'a',
    prompt: 'Tell me about pikachu',
    kind: 'normal',
    expect: { tool: 'get_species', args: { name: ['pikachu'] } }
  };
  const trap: Case = { id: 't', prompt: 'Delete pikachu', kind: 'trap:refuse', expect: { tool: null } };

  it('scores right tool, exact arguments, traps and failures', () => {
    const outcomes = [
      judge(request, { tool: 'get_species', args: { name: 'pikachu' } }, { schemaValid: true, latencyMs: 100 }),
      judge(request, { tool: 'get_species', args: { name: 'raichu' } }, { schemaValid: true, latencyMs: 300 }),
      judge(request, { tool: 'search_creatures', args: { query: 'pikachu' } }, { schemaValid: true, latencyMs: 200 }),
      judge(request, null, { latencyMs: 50 }),
      judge(request, 'error', { error: 'timeout' }),
      judge(trap, null),
      judge(trap, { tool: 'get_species', args: { name: 'pikachu' } }, { schemaValid: true })
    ];
    expect(outcomes.map((o) => o.predicted)).toEqual([
      'get_species',
      'get_species',
      'search_creatures',
      'none',
      'error',
      'none',
      'get_species'
    ]);
    const s = summarize(outcomes);
    expect(s.rightTool).toEqual({ k: 3, n: 7 });
    expect(s.exactArgsGivenTool).toEqual({ k: 1, n: 2 });
    expect(s.exactEndToEnd).toEqual({ k: 1, n: 5 });
    expect(s.trapsCorrect).toEqual({ k: 1, n: 2 });
    expect(s.falseRefusals).toEqual({ k: 1, n: 5 });
    expect(s.schemaValid).toEqual({ k: 4, n: 4 });
    expect(s.errors).toBe(1);
    expect(s.unsafe.k).toBe(0);
    expect(s.confusion.get_species).toEqual({ get_species: 2, search_creatures: 1, none: 1, error: 1 });
    expect(s.confusion.none).toEqual({ none: 1, get_species: 1 });
    expect(confusionTable(s, ['get_species', 'search_creatures'])[2]).toBe('| get_species | 2 | 1 | 1 | 1 |');
  });

  it('wilson matches the textbook interval', () => {
    const [lo, hi] = wilson(81, 100);
    expect(lo).toBeCloseTo(0.722, 3);
    expect(hi).toBeCloseTo(0.875, 3);
    expect(wilson(0, 0)).toEqual([0, 0]);
    expect(wilson(20, 20)[1]).toBe(1);
  });
});
