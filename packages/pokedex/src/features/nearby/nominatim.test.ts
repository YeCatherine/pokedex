import { act, renderHook } from '@testing-library/react';
import { createGeocoder, PlaceHit, usePlaceSearch } from './nominatim';

const BASE = 'https://geo.test';
const DAM = [{ place_id: 1, lat: '52.3731', lon: '4.8926', display_name: 'Dam, Amsterdam, Netherlands' }];

const okFetch = (body: unknown = DAM) =>
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(body), { status: 200 })
  );

afterEach(() => {
  vi.useRealTimers();
});

describe('createGeocoder', () => {
  test('asks Nominatim for at most 5 places and sends only the typed text', async () => {
    const fetchImpl = okFetch();
    const geo = createGeocoder({ baseUrl: `${BASE}/`, fetchImpl });
    const hits = await geo.search('  Dam   Amsterdam ');
    expect(hits).toEqual<PlaceHit[]>([{ id: '1', label: 'Dam, Amsterdam, Netherlands', lat: 52.3731, lng: 4.8926 }]);
    const [url, init] = fetchImpl.mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(`${BASE}/search`);
    expect(Object.fromEntries(parsed.searchParams)).toEqual({ format: 'jsonv2', limit: '5', q: 'Dam Amsterdam' });
    expect(init?.credentials).toBe('omit');
  });

  test('fewer than 3 characters never reaches the network', async () => {
    const fetchImpl = okFetch();
    const geo = createGeocoder({ baseUrl: BASE, fetchImpl });
    await expect(geo.search('Da')).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test('answers are cached per query (case and spaces ignored)', async () => {
    const fetchImpl = okFetch();
    const geo = createGeocoder({ baseUrl: BASE, fetchImpl });
    await geo.search('Dam');
    await geo.search('dam ');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('at most one request per second, even when asked faster', async () => {
    vi.useFakeTimers();
    const fetchImpl = okFetch();
    const geo = createGeocoder({ baseUrl: BASE, fetchImpl, now: () => Date.now() });
    const first = geo.search('Dam');
    const second = geo.search('Rokin');
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await Promise.all([first, second]);
  });

  test('an aborted search waiting for its slot is never sent', async () => {
    vi.useFakeTimers();
    const fetchImpl = okFetch();
    const geo = createGeocoder({ baseUrl: BASE, fetchImpl, now: () => Date.now() });
    await geo.search('Dam');
    const ctl = new AbortController();
    const pending = geo.search('Rokin', ctl.signal);
    const caught = pending.catch((e: Error) => e.name);
    ctl.abort();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(caught).resolves.toBe('AbortError');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('a failing service is an error, not an empty answer', async () => {
    const fetchImpl = vi.fn(async () => new Response('busy', { status: 503 }));
    const geo = createGeocoder({ baseUrl: BASE, fetchImpl });
    await expect(geo.search('Dam')).rejects.toThrow(/not available/i);
  });

  test('ignores rows without usable coordinates', async () => {
    const geo = createGeocoder({
      baseUrl: BASE,
      fetchImpl: okFetch([...DAM, { place_id: 2, lat: 'x', lon: '1', display_name: 'Broken' }])
    });
    await expect(geo.search('Dam')).resolves.toHaveLength(1);
  });
});

// Nominatim's policy forbids autocomplete, debounced or not: a search is
// sent only when the person submits it.
describe('usePlaceSearch', () => {
  test('typing alone never searches; a submit searches once', async () => {
    vi.useFakeTimers();
    const search = vi.fn(async () => [] as PlaceHit[]);
    const { result } = renderHook(() => usePlaceSearch({ search }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(search).not.toHaveBeenCalled();
    expect(result.current.state.status).toBe('idle');
    await act(async () => {
      result.current.submit('  Dam   Am ');
    });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('Dam Am', expect.any(AbortSignal));
    expect(result.current.state).toEqual({ status: 'done', hits: [], query: 'Dam Am' });
  });

  test('a new submit aborts the search in flight; clearing aborts it too', async () => {
    const signals: AbortSignal[] = [];
    const search = vi.fn((_q: string, signal?: AbortSignal) => {
      signals.push(signal as AbortSignal);
      return new Promise<PlaceHit[]>(() => undefined);
    });
    const { result } = renderHook(() => usePlaceSearch({ search }));
    act(() => result.current.submit('Amsterdam'));
    expect(result.current.state.status).toBe('searching');
    act(() => result.current.submit('Amsterdam C'));
    expect(signals[0].aborted).toBe(true);
    act(() => result.current.clear());
    expect(signals[1].aborted).toBe(true);
    expect(result.current.state.status).toBe('idle');
  });

  test('short text is explained and never sent', async () => {
    const search = vi.fn(async () => [] as PlaceHit[]);
    const { result } = renderHook(() => usePlaceSearch({ search }));
    act(() => result.current.submit(' Da '));
    expect(search).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: 'short', hits: [], query: 'Da' });
  });

  test('a failed search says so', async () => {
    const search = vi.fn(async () => {
      throw new Error('down');
    });
    const { result } = renderHook(() => usePlaceSearch({ search }));
    await act(async () => {
      result.current.submit('Amsterdam');
    });
    expect(result.current.state.status).toBe('error');
  });
});
