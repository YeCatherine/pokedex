import { describe, expect, it } from 'vitest';
import {
  applyAskEvent,
  ASK_STREAM_START,
  askStream,
  askStreamUrl,
  stopAsk,
  type AskStreamEvent,
  type StreamFetch
} from './askStream';
import type { AskResult } from './ask';

const result = (): AskResult =>
  ({
    hits: [{ id: 7, name: 'tidewhisk', why: [] }],
    facets: [],
    answer: null,
    answerStatus: 'pending',
    filter: {
      types: ['water'],
      move: null,
      ability: null,
      minStats: [],
      sortBy: 'speed',
      evolvesFrom: null,
      evolvesInto: null,
      evolvesWithItem: false,
      names: []
    },
    traceId: 'abc'
  }) as unknown as AskResult;

const model = { text: 'tidewhisk is fastest (90).', cited: ['tidewhisk'], source: 'model', model: 'qwen3:1.7b' };
const facts = { text: 'tidewhisk has the highest speed (90).', cited: ['tidewhisk'], source: 'facts', model: null };

const run = (events: AskStreamEvent[]) => events.reduce(applyAskEvent, ASK_STREAM_START);

describe('streamed answers', () => {
  it('shows the hits, grows the draft, then swaps in the checked answer', () => {
    const mid = run([
      { event: 'hits', data: result() },
      { event: 'delta', data: { text: 'tidewhisk ' } },
      { event: 'delta', data: { text: 'is' } }
    ]);
    expect(mid).toMatchObject({ draft: 'tidewhisk is', streaming: true });
    expect(mid.result?.hits[0].name).toBe('tidewhisk');
    const end = applyAskEvent(mid, { event: 'final', data: { answer: model as never, answerStatus: 'ok' } });
    expect(end).toMatchObject({ draft: '', streaming: false, replaced: false });
    expect(end.result?.answer?.text).toBe(model.text);
  });

  it('says so when the draft is replaced by the catalogue facts', () => {
    const end = run([
      { event: 'hits', data: result() },
      { event: 'delta', data: { text: 'speed 999' } },
      { event: 'final', data: { answer: facts as never, answerStatus: 'ungrounded' } }
    ]);
    expect(end.replaced).toBe(true);
    expect(end.result?.answer?.source).toBe('facts');
    // No draft, no model: the facts answer is not a replacement.
    expect(
      run([
        { event: 'hits', data: result() },
        { event: 'final', data: { answer: facts as never, answerStatus: 'ok' } }
      ]).replaced
    ).toBe(false);
  });

  it('Stop keeps the hits and drops the unfinished draft', () => {
    const stopped = stopAsk(
      run([
        { event: 'hits', data: result() },
        { event: 'delta', data: { text: 'tide' } }
      ])
    );
    expect(stopped).toMatchObject({ draft: '', streaming: false, stopped: true });
    expect(stopped.result?.hits).toHaveLength(1);
  });

  it('finds the stream next to /graphql', () => {
    expect(askStreamUrl('http://127.0.0.1:5204/graphql')).toBe('http://127.0.0.1:5204/search/stream');
    expect(askStreamUrl('/graphql/')).toBe('/search/stream');
  });

  it('reads events split anywhere across network pieces', async () => {
    const text =
      'event: hits\ndata: ' +
      JSON.stringify(result()) +
      '\n\nevent: delta\ndata: {"text":"tide"}\n\nevent: final\ndata: {"answer":null,"answerStatus":"no-matches"}\n\n';
    const bytes = new TextEncoder().encode(text);
    let at = 0;
    const fetchFn: StreamFetch = async (_url, init) => {
      expect(JSON.parse(init.body)).toEqual({ q: 'fast', first: 12 });
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: async () =>
              at >= bytes.length ? { done: true } : { done: false, value: bytes.slice(at, (at += 5)) },
            cancel: async () => undefined
          })
        }
      };
    };
    const got: string[] = [];
    for await (const e of askStream('/search/stream', { q: 'fast', first: 12 }, fetchFn)) got.push(e.event);
    expect(got).toEqual(['hits', 'delta', 'final']);
  });

  it('fails clearly when the server refuses', async () => {
    const fetchFn: StreamFetch = async () => ({ ok: false, status: 503, body: null });
    await expect(askStream('/s', { q: 'x' }, fetchFn).next()).rejects.toThrow('Search answered 503');
  });
});
