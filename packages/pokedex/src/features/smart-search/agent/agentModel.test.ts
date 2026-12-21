import { describe, expect, test } from 'vitest';
import { AGENT_STREAM_START, applyAgentEvent, stopAgent, type AgentFinal } from '@pokedex/core';
import { agentAnnouncement, finalNote, stepStatus, stepSummary } from './agentModel';

const call = { id: 'c1', step: 1, tool: 'search', args: { q: 'water' } };
const result = {
  id: 'c1',
  step: 1,
  tool: 'search',
  ok: true,
  data: {},
  error: null,
  cited: ['reefray', 'ripplet'],
  latencyMs: 41.6
};
const final = (over: Partial<AgentFinal> = {}): AgentFinal => ({
  answer: {
    text: 'Reefray is fastest.',
    cited: ['reefray'],
    source: 'facts',
    provider: null,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 3
  },
  answerStatus: 'ok',
  planner: 'rules',
  fallback: null,
  stoppedBy: null,
  refusal: null,
  steps: 1,
  usage: { inputTokens: 0, outputTokens: 0 },
  traceId: null,
  ...over
});

describe('agent mode copy', () => {
  test('steps say their status and what they found', () => {
    let s = applyAgentEvent(AGENT_STREAM_START, { event: 'tool_call', data: call });
    expect(stepStatus(s.steps[0])).toBe('Running');
    expect(stepSummary(s.steps[0])).toBe('');
    s = applyAgentEvent(s, { event: 'tool_result', data: result });
    expect(stepStatus(s.steps[0])).toBe('Done');
    expect(stepSummary(s.steps[0])).toBe('2 creatures · 42 ms');
    const failed = applyAgentEvent(AGENT_STREAM_START, {
      event: 'tool_result',
      data: { ...result, ok: false, error: 'timeout' }
    });
    expect(stepSummary(failed.steps[0])).toBe('timeout');
  });

  test('announces each step once and the end, not every word', () => {
    const s1 = applyAgentEvent(AGENT_STREAM_START, { event: 'tool_call', data: call });
    expect(agentAnnouncement(AGENT_STREAM_START, s1)).toBe('Step 1: search');
    const s2 = applyAgentEvent(s1, { event: 'delta', data: { text: 'Ree' } });
    expect(agentAnnouncement(s1, s2)).toBeNull();
    expect(agentAnnouncement(s2, applyAgentEvent(s2, { event: 'final', data: final() }))).toBe('Answer ready.');
    expect(agentAnnouncement(s2, stopAgent(s2))).toBe('Agent stopped.');
  });

  test('says why there is no answer', () => {
    const end = (f: AgentFinal) => applyAgentEvent(AGENT_STREAM_START, { event: 'final', data: f });
    expect(finalNote(end(final()))).toBeNull();
    expect(
      finalNote(
        end(
          final({
            answer: null,
            answerStatus: 'refused',
            refusal: { reason: 'off_topic', message: 'I only answer about the catalogue.' }
          })
        )
      )
    ).toBe('I only answer about the catalogue.');
    expect(finalNote(end(final({ stoppedBy: 'max_steps' })))).toMatch(/steps limit/);
    expect(finalNote(end(final({ answer: null, answerStatus: 'no-matches' })))).toBe(
      'Nothing in the catalogue matches.'
    );
  });
});
