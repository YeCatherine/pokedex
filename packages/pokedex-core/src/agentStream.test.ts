import { describe, expect, it } from 'vitest';
import {
  AGENT_STREAM_START,
  agentStream,
  agentStreamUrl,
  applyAgentEvent,
  stopAgent,
  type AgentFinal,
  type AgentPlan,
  type AgentStreamEvent
} from './agentStream';
import type { StreamFetch } from './askStream';

const plan: AgentPlan = {
  question: 'compare the two fastest water types',
  planner: 'rules',
  model: null,
  intent: 'filter',
  confidence: 0.91,
  steps: [
    { tool: 'search', args: { types: ['water'], sort_by: 'speed', limit: 2 }, uses: null, why: 'Find the top 2' },
    { tool: 'compare', args: null, uses: 0, why: 'Compare them' }
  ],
  limits: { maxSteps: 6, maxTimeMs: 20000, maxTokens: 4000 },
  traceId: 'abc'
};

const answer = {
  text: 'reefray (95) is faster than ripplet (94).',
  cited: ['reefray', 'ripplet'],
  source: 'facts',
  provider: null,
  model: null,
  inputTokens: 0,
  outputTokens: 0,
  latencyMs: 0
};

const done = (over: Partial<AgentFinal> = {}): AgentFinal => ({
  answer,
  answerStatus: 'ok',
  planner: 'rules',
  fallback: null,
  stoppedBy: null,
  refusal: null,
  steps: 2,
  usage: { inputTokens: 0, outputTokens: 0 },
  traceId: 'abc',
  ...over
});

const call = (id: string, step: number, tool: string): AgentStreamEvent => ({
  event: 'tool_call',
  data: { id, step, tool, args: {} }
});
const result = (id: string, step: number, tool: string, ok = true): AgentStreamEvent => ({
  event: 'tool_result',
  data: {
    id,
    step,
    tool,
    ok,
    data: {},
    error: ok ? null : 'no creature called "water"',
    cited: ok ? ['reefray'] : [],
    latencyMs: 1.5
  }
});

const run = (events: AgentStreamEvent[]) => events.reduce(applyAgentEvent, AGENT_STREAM_START);

describe('agent stream', () => {
  it('keeps the plan, tracks each step from call to result, then shows the final answer', () => {
    const mid = run([{ event: 'plan', data: plan }, call('rules_1', 1, 'search')]);
    expect(mid.plan?.planner).toBe('rules');
    expect(mid.steps).toEqual([{ id: 'rules_1', step: 1, tool: 'search', args: {}, status: 'running', result: null }]);
    const end = run([
      { event: 'plan', data: plan },
      call('rules_1', 1, 'search'),
      result('rules_1', 1, 'search'),
      call('rules_2', 2, 'compare'),
      result('rules_2', 2, 'compare', false),
      { event: 'delta', data: { text: 'reefray (95) ' } },
      { event: 'final', data: done() }
    ]);
    expect(end.steps.map((s) => s.status)).toEqual(['done', 'failed']);
    expect(end.steps[0].result).toMatchObject({ ok: true, cited: ['reefray'], latencyMs: 1.5 });
    expect(end).toMatchObject({ draft: '', streaming: false, replaced: false, stopped: false });
    expect(end.final?.answer?.text).toBe(answer.text);
  });

  it('grows the draft while the answer is written', () => {
    const s = run([
      { event: 'plan', data: plan },
      { event: 'delta', data: { text: 'reefray ' } },
      { event: 'delta', data: { text: 'is' } }
    ]);
    expect(s).toMatchObject({ draft: 'reefray is', streaming: true, final: null });
  });

  it('says so when a model draft is replaced by the facts answer', () => {
    const end = run([
      { event: 'plan', data: { ...plan, planner: 'model', model: 'ollama:qwen3:1.7b' } },
      { event: 'delta', data: { text: 'reefray has speed 120' } },
      { event: 'final', data: done({ planner: 'model', answerStatus: 'ungrounded', fallback: 'rules' }) }
    ]);
    expect(end.replaced).toBe(true);
    expect(end.final?.fallback).toBe('rules');
    // The rules' own facts answer is not a replacement.
    expect(
      run([
        { event: 'delta', data: { text: answer.text } },
        { event: 'final', data: done() }
      ]).replaced
    ).toBe(false);
  });

  it('keeps a refusal and its polite message', () => {
    const refusal = {
      reason: 'out_of_scope',
      message: 'I can only answer questions about the creatures in this catalogue.'
    };
    const end = run([
      { event: 'plan', data: { ...plan, steps: [] } },
      { event: 'final', data: done({ answer: null, answerStatus: 'refused', refusal, steps: 0 }) }
    ]);
    expect(end.final?.refusal).toEqual(refusal);
    expect(end.steps).toEqual([]);
    expect(end.streaming).toBe(false);
  });

  it('Stop keeps the steps so far, marks the running one stopped and drops the draft', () => {
    const stopped = stopAgent(
      run([{ event: 'plan', data: plan }, call('rules_1', 1, 'search'), { event: 'delta', data: { text: 'reef' } }])
    );
    expect(stopped).toMatchObject({ draft: '', streaming: false, stopped: true });
    expect(stopped.steps[0].status).toBe('stopped');
    // Stopping a finished run changes nothing.
    const finished = run([{ event: 'final', data: done() }]);
    expect(stopAgent(finished)).toBe(finished);
  });

  it('finds the stream next to /graphql', () => {
    expect(agentStreamUrl('http://127.0.0.1:5904/graphql')).toBe('http://127.0.0.1:5904/agent/stream');
    expect(agentStreamUrl('/graphql/')).toBe('/agent/stream');
  });

  it('reads the events split anywhere across network pieces and ignores unknown ones', async () => {
    const text = [
      `event: plan\ndata: ${JSON.stringify(plan)}\n\n`,
      `event: tool_call\ndata: ${JSON.stringify({ id: 'rules_1', step: 1, tool: 'search', args: {} })}\n\n`,
      'event: heartbeat\ndata: {}\n\n',
      `event: final\ndata: ${JSON.stringify(done())}\n\n`
    ].join('');
    const bytes = new TextEncoder().encode(text);
    let at = 0;
    let sent: { url: string; body: unknown; accept?: string; signal?: AbortSignal } | null = null;
    const abort = new AbortController();
    const fetchFn: StreamFetch = async (url, init) => {
      sent = { url, body: JSON.parse(init.body), accept: init.headers.accept, signal: init.signal };
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: async () =>
              at >= bytes.length ? { done: true } : { done: false, value: bytes.slice(at, (at += 7)) },
            cancel: async () => undefined
          })
        }
      };
    };
    const got: string[] = [];
    for await (const e of agentStream(
      '/agent/stream',
      { q: 'compare the two fastest water types' },
      fetchFn,
      abort.signal
    ))
      got.push(e.event);
    expect(got).toEqual(['plan', 'tool_call', 'final']);
    expect(sent).toEqual({
      url: '/agent/stream',
      body: { q: 'compare the two fastest water types' },
      accept: 'text/event-stream',
      signal: abort.signal
    });
  });

  it('fails clearly when the server refuses', async () => {
    const fetchFn: StreamFetch = async () => ({ ok: false, status: 503, body: null });
    await expect(agentStream('/agent/stream', { q: 'x' }, fetchFn).next()).rejects.toThrow('Agent answered 503');
  });
});
