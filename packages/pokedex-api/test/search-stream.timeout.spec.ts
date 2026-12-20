import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';
import { TRACE, hits, sse, timedService } from './search-stream.fixtures';

const kinds = (payload: string) =>
  payload
    .trim()
    .split('\n\n')
    .map((block) => ({ event: block.split('\n')[0].slice('event: '.length), data: JSON.parse(block.split('\n')[1].slice('data: '.length)) }));

const final = { answer: { text: 'tidewhisk.', cited: ['tidewhisk'], source: 'model', provider: 'ollama', model: 'qwen3:1.7b' }, answer_status: 'ok' };

/**
 * Matches come fast; a local model can take seconds before its first word
 * (loading into memory). The wait for the matches and the wait while the
 * model writes have separate limits.
 */
describe('POST /search/stream time limits', () => {
  let app: INestApplication;
  const start = async (fetch: FetchLike, env: Record<string, string>) => {
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, SEARCH_SERVICE_URL: 'http://search.test', ...env }), new FakeUpstream(), fetch);
    await app.init();
  };
  const post = () =>
    inject(app.getHttpAdapter().getInstance(), {
      method: 'POST',
      url: '/search/stream',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ q: 'fast water creatures' })
    });
  afterEach(async () => app?.close());

  it('waits for a slow model to start writing longer than for the matches', async () => {
    await start(timedService([[0, sse('hits', hits(TRACE))], [300, sse('delta', { text: 'tidewhisk.' })], [0, sse('final', final)]]), {
      SEARCH_TIMEOUT_MS: '100',
      SEARCH_ANSWER_TIMEOUT_MS: '2000'
    });
    const got = kinds((await post()).payload);
    expect(got.map((e) => e.event)).toEqual(['hits', 'delta', 'final']);
    expect(got[2].data.answerStatus).toBe('ok');
  });

  it('gives up on the answer after the answer limit and keeps the matches', async () => {
    await start(timedService([[0, sse('hits', hits(TRACE))], [600, sse('delta', { text: 'late' })], [0, sse('final', final)]]), {
      SEARCH_TIMEOUT_MS: '100',
      SEARCH_ANSWER_TIMEOUT_MS: '200'
    });
    const got = kinds((await post()).payload);
    expect(got.map((e) => e.event)).toEqual(['hits', 'final']);
    expect(got[1].data).toEqual({ answer: null, answerStatus: 'unavailable' });
  });

  it('still answers 503 when the matches themselves are late', async () => {
    await start(timedService([[400, sse('hits', hits(TRACE))]]), { SEARCH_TIMEOUT_MS: '100', SEARCH_ANSWER_TIMEOUT_MS: '5000' });
    const res = await post();
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('SEARCH_TIMEOUT');
  });
});
