import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AgentPanel from './AgentPanel';

vi.mock('../../../config', () => ({ GRAPHQL_URL: 'http://api.test/graphql' }));

/** A server-sent event stream the test writes to piece by piece. */
function scriptedStream() {
  const encoder = new TextEncoder();
  let push!: ReadableStreamDefaultController<Uint8Array>;
  let signal: AbortSignal | undefined;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (push = c) });
  const fetchMock = vi.fn(async (_url: string, init: { signal?: AbortSignal; body: string }) => {
    signal = init.signal;
    signal?.addEventListener('abort', () => push.error(new DOMException('aborted', 'AbortError')));
    return { ok: true, status: 200, body };
  });
  const send = (event: string, data: unknown) =>
    act(async () => push.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)));
  return { fetchMock, send, end: () => act(async () => push.close()), aborted: () => Boolean(signal?.aborted) };
}

const plan = {
  question: 'fastest water',
  planner: 'rules',
  model: null,
  intent: 'rank',
  confidence: 0.9,
  steps: [{ tool: 'search', args: { q: 'water' }, uses: null, why: 'find water types' }],
  limits: { maxSteps: 4, maxTimeMs: 20000, maxTokens: 2000 },
  traceId: 'a'.repeat(32)
};
const call = { id: 'c1', step: 1, tool: 'search', args: { q: 'water' } };
const result = {
  id: 'c1',
  step: 1,
  tool: 'search',
  ok: true,
  data: {},
  error: null,
  cited: ['reefray'],
  latencyMs: 12
};
const final = {
  answer: {
    text: 'Reefray is the fastest.',
    cited: ['reefray'],
    source: 'facts',
    provider: null,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 1
  },
  answerStatus: 'ok',
  planner: 'rules',
  fallback: null,
  stoppedBy: null,
  refusal: null,
  steps: 1,
  usage: { inputTokens: 0, outputTokens: 0 },
  traceId: null
};

const renderPanel = (q = 'fastest water') =>
  render(
    <MemoryRouter>
      <AgentPanel q={q} />
    </MemoryRouter>
  );

describe('Agent mode streaming', () => {
  let stream: ReturnType<typeof scriptedStream>;
  beforeEach(() => {
    stream = scriptedStream();
    vi.stubGlobal('fetch', stream.fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  test('plan, steps as they run, the draft, then the grounded answer', async () => {
    renderPanel();
    await waitFor(() => expect(stream.fetchMock).toHaveBeenCalled());
    const [url, init] = stream.fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/agent/stream');
    expect(JSON.parse(init.body)).toEqual({ q: 'fastest water' });

    await stream.send('plan', plan);
    expect(screen.getByRole('region', { name: 'Plan' })).toHaveTextContent('find water types');
    await stream.send('tool_call', call);
    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(steps).toHaveTextContent('Running');
    expect(screen.getByRole('status')).toHaveTextContent('Step 1: search');
    await stream.send('tool_result', result);
    expect(steps).toHaveTextContent('Done');
    expect(steps).toHaveTextContent('1 creature · 12 ms');

    await stream.send('delta', { text: 'Reefray is' });
    expect(screen.getByRole('region', { name: 'Answer' })).toHaveAttribute('aria-busy', 'true');
    await stream.send('final', final);
    await stream.end();
    const answer = screen.getByRole('region', { name: 'Answer' });
    expect(answer).not.toHaveAttribute('aria-busy');
    expect(answer).toHaveTextContent('Reefray is the fastest.');
    expect(answer).toHaveTextContent('Built from the tool results');
    expect(screen.getByRole('link', { name: 'reefray' })).toHaveAttribute('href', '/pokemon/reefray');
    expect(screen.getByRole('status')).toHaveTextContent('Answer ready.');
  });

  test('Stop ends the request, keeps the steps and moves focus to the note', async () => {
    renderPanel();
    await stream.send('tool_call', call);
    await stream.send('delta', { text: 'Reef' });
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stream.aborted()).toBe(true);
    expect(screen.getByRole('list', { name: 'Steps' })).toHaveTextContent('Stopped');
    expect(screen.getByText('Agent stopped. The steps above are what it did so far.')).toHaveFocus();
  });

  test('an API without the agent says so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404, body: null }))
    );
    renderPanel();
    expect(await screen.findByRole('alert')).toHaveTextContent('does not offer the agent yet');
  });
});
