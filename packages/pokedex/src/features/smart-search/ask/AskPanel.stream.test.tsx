import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AskPanel from './AskPanel';

vi.mock('../../../config', () => ({
  DESKTOP: false,
  ASK_AVAILABLE: true,
  GRAPHQL_URL: 'http://api.test/graphql',
  SPRITE_BASE_URL: '/sprites'
}));

const hits = {
  hits: [
    { id: 7, name: 'tidewhisk', why: ['type water'] },
    { id: 9, name: 'reefray', why: ['type water'] }
  ],
  facets: [{ type: 'water', count: 2 }],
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
  traceId: 'a'.repeat(32)
};
const facts = { text: 'tidewhisk has the highest speed (90).', cited: ['tidewhisk'], source: 'facts', model: null };
const model = { text: 'tidewhisk is the fastest.', cited: ['tidewhisk'], source: 'model', model: 'qwen3:1.7b' };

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

/** The panel bound to the URL, as the popup binds it on /ask. */
const OnAskRoute: React.FC = () => {
  const [params, setParams] = useSearchParams();
  return <AskPanel params={params} setParams={setParams} />;
};

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <OnAskRoute />
    </MemoryRouter>
  );

describe('Ask streaming in Smart search', () => {
  let stream: ReturnType<typeof scriptedStream>;
  beforeEach(() => {
    stream = scriptedStream();
    vi.stubGlobal('fetch', stream.fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  test('shows the matches at once, the draft as it is written, then the checked answer', async () => {
    renderAt('/ask?q=fastest%20water');
    await waitFor(() => expect(stream.fetchMock).toHaveBeenCalled());
    const [url, init] = stream.fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/search/stream');
    expect(JSON.parse(init.body)).toEqual({ q: 'fastest water', first: 12, filter: null });

    await stream.send('hits', hits);
    expect(await screen.findByRole('list', { name: 'Matches' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 matches for “fastest water”. Writing the answer…');
    const draft = screen.getByRole('region', { name: 'Answer' });
    expect(draft).toHaveAttribute('aria-busy', 'true');

    await stream.send('delta', { text: 'tidewhisk is ' });
    await stream.send('delta', { text: 'the fastest.' });
    expect(draft).toHaveTextContent('tidewhisk is the fastest.');
    expect(draft).toHaveTextContent('Draft. It is checked against the catalogue');

    await stream.send('final', { answer: model, answerStatus: 'ok' });
    await stream.end();
    const answer = screen.getByRole('region', { name: 'Answer' });
    expect(answer).not.toHaveAttribute('aria-busy');
    expect(answer).toHaveTextContent('tidewhisk is the fastest.');
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Answer ready.');
  });

  test('Stop ends the request, keeps the matches and moves focus to the note', async () => {
    renderAt('/ask?q=fastest%20water');
    await stream.send('hits', hits);
    await stream.send('delta', { text: 'tidewhisk is' });
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(stream.aborted()).toBe(true);
    expect(screen.queryByRole('region', { name: 'Answer' })).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Matches' })).toBeInTheDocument();
    expect(screen.getByText('Answer stopped. The matches below are complete.')).toHaveFocus();
  });

  test('says so when the draft is replaced by the catalogue facts', async () => {
    renderAt('/ask?q=fastest%20water');
    await stream.send('hits', hits);
    await stream.send('delta', { text: 'speed 999' });
    await stream.send('final', { answer: facts, answerStatus: 'ungrounded' });
    expect(screen.getByRole('region', { name: 'Answer' })).toHaveTextContent(facts.text);
    expect(screen.getByText(/did not match the catalogue/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Answer' })).not.toHaveTextContent('speed 999');
  });

  test('says the answer could not be written when the model gives up, and keeps the matches', async () => {
    renderAt('/ask?q=fastest%20water');
    await stream.send('hits', hits);
    await stream.send('final', { answer: null, answerStatus: 'unavailable' });
    await stream.end();
    expect(screen.getByRole('list', { name: 'Matches' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    expect(
      screen.getByText('The answer could not be written this time. The matches below are complete.')
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 matches for “fastest water”. No written answer this time.');
  });

  test('a refused request shows the service error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, body: null }))
    );
    renderAt('/ask?q=fastest%20water');
    expect(await screen.findByRole('alert')).toHaveTextContent(/unavailable|cannot|try again/i);
  });
});
