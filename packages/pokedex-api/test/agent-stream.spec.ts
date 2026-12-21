import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';
import { final, plan, toolCall, toolResult } from './agent-stream.fixtures';
import { TRACE, service, sse, timedService } from './search-stream.fixtures';

const events = (payload: string) =>
  payload
    .trim()
    .split('\n\n')
    .map((block) => {
      const [e, d] = block.split('\n');
      return { event: e.slice('event: '.length), data: JSON.parse(d.slice('data: '.length)) };
    });

describe('POST /agent/stream (the search service agent, relayed)', () => {
  let app: INestApplication;
  const start = async (fetch: FetchLike, env: Record<string, string> = {}) => {
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, SEARCH_SERVICE_URL: 'http://search.test', ...env }), new FakeUpstream(), fetch);
    await app.init();
  };
  const post = (payload: unknown, headers: Record<string, string> = {}) =>
    inject(app.getHttpAdapter().getInstance(), {
      method: 'POST',
      url: '/agent/stream',
      headers: { 'content-type': 'application/json', ...headers },
      payload: JSON.stringify(payload)
    });

  afterEach(async () => app?.close());

  it('relays the plan, each tool call and result, the draft and the final answer in camelCase, in one trace', async () => {
    const seen: { headers?: Record<string, string>; body?: unknown } = {};
    const text = final.answer.text;
    await start(service([sse('plan', plan), sse('tool_call', toolCall), sse('tool_result', toolResult), sse('delta', { text }), sse('final', final)], seen));
    const res = await post({ q: '  compare the two fastest water types ' }, { traceparent: `00-${TRACE}-00f067aa0ba902b7-01` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.headers['cache-control']).toBe('no-store');
    const got = events(res.payload);
    expect(got.map((e) => e.event)).toEqual(['plan', 'tool_call', 'tool_result', 'delta', 'final']);
    expect(got[0].data).toEqual({
      question: plan.question,
      planner: 'rules',
      model: null,
      intent: 'filter',
      confidence: 0.91,
      steps: [
        { tool: 'search', args: { types: ['water'], sort_by: 'speed', limit: 2 }, uses: null, why: 'Find the top 2 for the filter' },
        { tool: 'compare', args: null, uses: 0, why: 'Compare them stat by stat' }
      ],
      limits: { maxSteps: 6, maxTimeMs: 20000, maxTokens: 4000 },
      traceId: TRACE
    });
    expect(got[1].data).toEqual(toolCall);
    expect(got[2].data).toEqual({ id: 'rules_1', step: 1, tool: 'search', ok: true, data: toolResult.data, error: null, cited: ['reefray', 'ripplet'], latencyMs: 1.4 });
    expect(got[3].data).toEqual({ text });
    expect(got[4].data).toEqual({
      answer: { text, cited: ['reefray', 'ripplet'], source: 'facts', provider: null, model: null, inputTokens: 0, outputTokens: 0, latencyMs: 0 },
      answerStatus: 'ok',
      planner: 'rules',
      fallback: null,
      stoppedBy: null,
      refusal: null,
      steps: 2,
      usage: { inputTokens: 0, outputTokens: 0 },
      traceId: TRACE
    });
    expect(seen.body).toEqual({ q: 'compare the two fastest water types' });
    expect(seen.headers?.traceparent).toMatch(new RegExp(`^00-${TRACE}-[0-9a-f]{16}-01$`));
    expect(seen.headers?.traceparent).not.toContain('00f067aa0ba902b7');
  });

  it('passes a polite refusal through', async () => {
    const refused = { ...final, answer: null, answer_status: 'refused', steps: 0, refusal: { reason: 'out_of_scope', message: 'I can only answer questions about the creatures in this catalogue.' } };
    await start(service([sse('plan', { ...plan, steps: [] }), sse('final', refused)], {}));
    const got = events((await post({ q: 'what is the weather in Paris' })).payload);
    expect(got.map((e) => e.event)).toEqual(['plan', 'final']);
    expect(got[1].data).toMatchObject({ answer: null, answerStatus: 'refused', refusal: { reason: 'out_of_scope' } });
  });

  it('rejects a bad request before calling the service', async () => {
    const seen: { body?: unknown } = {};
    await start(service([], seen));
    expect((await post({ q: '' })).statusCode).toBe(400);
    expect((await post({ q: 'x'.repeat(201) })).statusCode).toBe(400);
    const empty = await post({});
    expect(empty.statusCode).toBe(400);
    // The same { code, message } shape as /catalogues, so a client parses one error shape.
    expect(JSON.parse(empty.payload)).toEqual({ code: 'bad_request', message: 'q must be 1 to 200 characters' });
    expect(seen.body).toBeUndefined();
  });

  it('answers 503 when the service is down, before any event', async () => {
    await start(async () => ({ status: 503, json: async () => ({}), body: null }));
    const res = await post({ q: 'compare the two fastest water types' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'Search answered 503', code: 'SEARCH_UNAVAILABLE' });
  });

  it('answers 503 when even the plan is late', async () => {
    await start(timedService([[400, sse('plan', plan)]]), { SEARCH_TIMEOUT_MS: '100', SEARCH_ANSWER_TIMEOUT_MS: '5000' });
    const res = await post({ q: 'compare the two fastest water types' });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('SEARCH_TIMEOUT');
  });

  it('waits longer for a slow step than for the plan, then gives up and ends the stream cleanly', async () => {
    await start(
      timedService([
        [0, sse('plan', plan)],
        [300, sse('tool_call', toolCall)],
        [0, sse('tool_result', toolResult)],
        [700, sse('final', final)]
      ]),
      { SEARCH_TIMEOUT_MS: '100', SEARCH_ANSWER_TIMEOUT_MS: '500' }
    );
    const got = events((await post({ q: 'compare the two fastest water types' })).payload);
    expect(got.map((e) => e.event)).toEqual(['plan', 'tool_call', 'tool_result', 'final']);
    expect(got[3].data).toMatchObject({ answer: null, answerStatus: 'unavailable', refusal: null, stoppedBy: null });
  });
});
