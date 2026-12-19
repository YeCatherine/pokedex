import { describe, expect, it, vi } from 'vitest';
import { askLocal, toAskAnswer, type ServiceAnswer } from './localSearch';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

const body: ServiceAnswer = {
  hits: [{ name: 'shadewisp', why: ['words match'] }, { name: 'owlumen' }],
  parsed: {
    names: [],
    types: ['shade'],
    move: null,
    ability: null,
    min_stats: { speed: 75 },
    sort_by: null,
    evolves_from: null,
    evolves_into: null,
    evolves_with_item: false
  },
  trace_id: '0af7651916cd43dd8448eb211c80319c'
};

describe('desktop search', () => {
  it('maps the engine answer the way pokedex-api maps the service answer', () => {
    expect(toAskAnswer(body)).toEqual({
      hits: [
        { id: null, name: 'shadewisp', why: ['words match'] },
        { id: null, name: 'owlumen', why: [] }
      ],
      filter: {
        names: [],
        types: ['shade'],
        move: null,
        ability: null,
        minStats: [{ name: 'speed', value: 75 }],
        sortBy: null,
        evolvesFrom: null,
        evolvesInto: null,
        evolvesWithItem: false
      },
      facets: [],
      answer: null,
      answerStatus: 'not-asked',
      traceId: '0af7651916cd43dd8448eb211c80319c'
    });
  });

  it("asks the app's search command with the question and page size", async () => {
    invoke.mockResolvedValueOnce(body);
    const answer = await askLocal('a ghost that strikes from the shadows', 12);
    expect(invoke).toHaveBeenCalledWith('search', { q: 'a ghost that strikes from the shadows', k: 12 });
    expect(answer.hits.map((h) => h.name)).toEqual(['shadewisp', 'owlumen']);
  });
});
