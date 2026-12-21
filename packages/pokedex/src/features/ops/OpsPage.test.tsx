import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import OpsPage from './OpsPage';
import { summary } from './fixtures';

vi.mock('../../config', () => ({
  OPS_AVAILABLE: true,
  GRAPHQL_URL: 'http://api.test/graphql'
}));

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
  ok: status < 400,
  status,
  headers: new Headers(headers),
  json: async () => body
});

let hidden = false;
let reducedMotion = false;

/** Lets pending fetches and state updates settle. */
const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });

const renderPage = async () => {
  render(
    <MemoryRouter initialEntries={['/ops']}>
      <OpsPage />
    </MemoryRouter>
  );
  await flush();
};

const tick = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
};

/** The page shows local time; the tests pin the instant, not the zone. */
const at = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour12: false });

const tile = (name: string) => screen.getByRole('listitem', { name });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2026-12-20T12:00:05Z'));
  hidden = false;
  reducedMotion = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible')
  });
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('reduce') && reducedMotion,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Ops page', () => {
  test('shows the key numbers as text with units, and tables for the detail', async () => {
    const fetchMock = vi.fn(async () => json(200, summary()));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    expect(fetchMock).toHaveBeenCalledWith('http://api.test/ops/summary', expect.objectContaining({ method: 'GET' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ops' })).toBeInTheDocument();
    // Status in words with a label, never colour alone.
    expect(screen.getByText('Answering, with 0% errors and 25% fallbacks to the facts.')).toBeInTheDocument();
    expect(screen.getByText('Warning:')).toBeInTheDocument();

    expect(within(tile('Answer time, p95')).getByText('1.41 s')).toBeInTheDocument();
    expect(within(tile('Answer time, p95')).getByText('p50 615 ms, 4 requests')).toBeInTheDocument();
    expect(within(tile('First words, p50')).getByText('420 ms')).toBeInTheDocument();
    expect(within(tile('Fallback to facts')).getByText('25%')).toBeInTheDocument();
    expect(
      within(tile('Fallback to facts')).getByText('1 of 4 model answers replaced by the facts answer')
    ).toBeInTheDocument();
    expect(within(tile('Grounded')).getByText('75%')).toBeInTheDocument();
    expect(within(tile('Errors')).getByText('0%')).toBeInTheDocument();
    expect(within(tile('Cost per request')).getByText('$0')).toBeInTheDocument();
    expect(within(tile('Tokens per request')).getByText('240')).toBeInTheDocument();
    expect(within(tile('Cache hit rate')).getByText('75%')).toBeInTheDocument();
    expect(within(tile('API requests')).getByText('12')).toBeInTheDocument();

    const stages = screen.getByRole('table', { name: 'Search latency by stage' });
    expect(
      within(stages)
        .getAllByRole('row')
        .map((r) => r.textContent)
    ).toEqual([
      'StageRequestsp50p95',
      'Retrieval42.4 ms3.9 ms',
      'First words of the answer3420 ms1.31 s',
      'Writing the answer4610 ms1.40 s',
      'Whole request4615 ms1.41 s'
    ]);
    const counters = screen.getByRole('table', { name: 'API counters' });
    expect(within(counters).getByRole('row', { name: 'Rate-limit rejections (429) 1' })).toBeInTheDocument();
    const models = screen.getByRole('table', { name: 'Models' });
    expect(within(models).getByRole('row', { name: 'ollama qwen3:1.7b 4' })).toBeInTheDocument();
  });

  test('says when nothing has been measured yet', async () => {
    const empty = summary({ search: { status: 'ok', summary: null } });
    empty.api.requests.total = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(200, empty))
    );
    await renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'No traffic yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask a question' })).toHaveAttribute('href', '/ask');
  });

  test('a failed first load is an error with a retry', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(json(200, summary()));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    expect(screen.getByRole('heading', { name: 'The Ops numbers could not be loaded' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await flush();
    expect(screen.getByRole('table', { name: 'Search latency by stage' })).toBeInTheDocument();
  });

  test('a failed refresh keeps the last numbers and says how old they are', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, summary())).mockResolvedValue(json(503, {}));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    await tick(5000);
    expect(screen.getByRole('alert')).toHaveTextContent(
      `Could not refresh (the server answered 503). Showing the numbers from ${at('2026-12-20T12:00:05Z')}.`
    );
    expect(screen.getByRole('table', { name: 'Search latency by stage' })).toBeInTheDocument();
  });

  test('refreshes every 5 seconds, pauses while the tab is hidden and catches up when it is back', async () => {
    const fetchMock = vi.fn(async () => json(200, summary()));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(5000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    hidden = true;
    fireEvent(document, new Event('visibilitychange'));
    await tick(20000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Auto-refresh paused while this tab is hidden/)).toBeInTheDocument();
    hidden = false;
    fireEvent(document, new Event('visibilitychange'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await tick(5000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test('auto-refresh can be paused and resumed, and Refresh now announces the update', async () => {
    const fetchMock = vi.fn(async () => json(200, summary()));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    const toggle = screen.getByRole('button', { name: 'Auto-refresh every 5 s' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    // The state is a tick in a box as well as the pressed styling.
    expect(toggle.querySelectorAll('svg path')).toHaveLength(1);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle.querySelectorAll('svg path')).toHaveLength(0);
    await tick(15000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status')).toHaveTextContent(`Numbers updated at ${at('2026-12-20T12:00:20Z')}.`);
  });

  test('a 429 pauses refreshing for Retry-After, calmly, then 5 s polling resumes', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(200, summary()))
      .mockResolvedValueOnce(json(429, {}, { 'retry-after': '30' }))
      .mockResolvedValue(json(200, summary()));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    await tick(5000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // A backoff is not an error: no alert, the numbers stay, a quiet note says why.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/Refresh paused: the server asked for a break\. Next try in 30 s\./)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Search latency by stage' })).toBeInTheDocument();
    await tick(29000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tick(1000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(/Refresh paused/)).not.toBeInTheDocument();
    expect(screen.getByText(/Auto-refresh every 5 s\./)).toBeInTheDocument();
    await tick(5000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test('without Retry-After a 429 doubles the wait each time, up to 60 s', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, summary())).mockResolvedValue(json(429, {}));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    await tick(5000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const expected of [10000, 20000, 40000, 60000, 60000]) {
      const before = fetchMock.mock.calls.length;
      await tick(expected - 1000);
      expect(fetchMock).toHaveBeenCalledTimes(before);
      await tick(1000);
      expect(fetchMock).toHaveBeenCalledTimes(before + 1);
    }
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('with reduced motion the numbers wait for Refresh now', async () => {
    reducedMotion = true;
    const fetchMock = vi.fn(async () => json(200, summary()));
    vi.stubGlobal('fetch', fetchMock);
    await renderPage();
    expect(screen.getByRole('button', { name: 'Auto-refresh every 5 s' })).toHaveAttribute('aria-pressed', 'false');
    await tick(15000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
