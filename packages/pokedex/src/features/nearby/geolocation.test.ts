import { act, renderHook } from '@testing-library/react';
import { GEO_TEXT, geoReducer, GeoState, useGeolocation } from './geolocation';

/** A fake navigator.geolocation whose callbacks the test fires by hand. */
const fakeGeolocation = () => {
  const pending: { ok: PositionCallback; fail?: PositionErrorCallback }[] = [];
  const watchers = new Map<number, { ok: PositionCallback; fail?: PositionErrorCallback }>();
  let nextId = 1;
  const geo = {
    getCurrentPosition: vi.fn((ok: PositionCallback, fail?: PositionErrorCallback) => {
      pending.push({ ok, fail });
    }),
    watchPosition: vi.fn((ok: PositionCallback, fail?: PositionErrorCallback) => {
      const id = nextId++;
      watchers.set(id, { ok, fail });
      return id;
    }),
    clearWatch: vi.fn((id: number) => {
      watchers.delete(id);
    })
  };
  const position = (lat: number, lng: number) =>
    ({ coords: { latitude: lat, longitude: lng, accuracy: 12 }, timestamp: Date.now() }) as GeolocationPosition;
  const error = (code: number) => ({ code, message: 'x' }) as GeolocationPositionError;
  return {
    geo: geo as unknown as Geolocation,
    mocks: geo,
    watchers,
    succeed: (lat: number, lng: number) => pending.shift()?.ok(position(lat, lng)),
    fail: (code: number) => pending.shift()?.fail?.(error(code)),
    move: (lat: number, lng: number) => watchers.forEach((w) => w.ok(position(lat, lng))),
    watchFail: (code: number) => watchers.forEach((w) => w.fail?.(error(code)))
  };
};

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

afterEach(() => {
  vi.useRealTimers();
  setVisibility('visible');
});

describe('geoReducer', () => {
  const idle: GeoState = { status: 'idle' };

  test('asking, then granted with the fix', () => {
    const asking = geoReducer(idle, { type: 'ask' });
    expect(asking.status).toBe('asking');
    const granted = geoReducer(asking, { type: 'fix', fix: { lat: 1, lng: 2, accuracy: 5 } });
    expect(granted).toEqual({ status: 'granted', fix: { lat: 1, lng: 2, accuracy: 5 } });
  });

  test.each([
    [1, 'denied'],
    [2, 'unavailable'],
    [3, 'timeout']
  ] as const)('error code %i is %s, never stuck asking', (code, status) => {
    const next = geoReducer({ status: 'asking' }, { type: 'fail', code });
    expect(next.status).toBe(status);
  });

  test('no Geolocation API (or not a secure page) is unavailable and says so', () => {
    const next = geoReducer(idle, { type: 'unsupported' });
    expect(next).toEqual({ status: 'unavailable', unsupported: true });
  });

  test('giving up only ends a pending ask', () => {
    expect(geoReducer({ status: 'asking' }, { type: 'give-up' }).status).toBe('timeout');
    const granted: GeoState = { status: 'granted', fix: { lat: 1, lng: 1, accuracy: 1 } };
    expect(geoReducer(granted, { type: 'give-up' })).toBe(granted);
  });

  test('every state has plain words; denied explains how to turn it back on', () => {
    expect(GEO_TEXT.idle).toBe('');
    expect(GEO_TEXT.asking).toMatch(/Asking/);
    expect(GEO_TEXT.denied).toMatch(/site settings/i);
    expect(GEO_TEXT.denied).toMatch(/search/i);
    expect(GEO_TEXT.timeout).toMatch(/too long/i);
    expect(GEO_TEXT.unsupported).toMatch(/search/i);
  });
});

describe('useGeolocation', () => {
  test('nothing is asked until locate() is called', () => {
    const f = fakeGeolocation();
    renderHook(() => useGeolocation({ geolocation: f.geo, onFix: vi.fn() }));
    expect(f.mocks.getCurrentPosition).not.toHaveBeenCalled();
    expect(f.mocks.watchPosition).not.toHaveBeenCalled();
  });

  test('locate: asking, then granted, and the fix is handed over', () => {
    const f = fakeGeolocation();
    const onFix = vi.fn();
    const { result } = renderHook(() => useGeolocation({ geolocation: f.geo, onFix }));
    act(() => result.current.locate());
    expect(result.current.state.status).toBe('asking');
    act(() => f.succeed(52.52, 13.405));
    expect(result.current.state.status).toBe('granted');
    expect(onFix).toHaveBeenCalledWith({ lat: 52.52, lng: 13.405, accuracy: 12 });
  });

  test('denied leaves the asking state', () => {
    const f = fakeGeolocation();
    const { result } = renderHook(() => useGeolocation({ geolocation: f.geo, onFix: vi.fn() }));
    act(() => result.current.locate());
    act(() => f.fail(1));
    expect(result.current.state.status).toBe('denied');
  });

  test('a browser that never answers does not stay "Asking…" forever', () => {
    vi.useFakeTimers();
    const f = fakeGeolocation();
    const { result } = renderHook(() => useGeolocation({ geolocation: f.geo, onFix: vi.fn(), timeoutMs: 1000 }));
    act(() => result.current.locate());
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.state.status).toBe('timeout');
  });

  test('no geolocation at all is unavailable, without throwing', () => {
    const { result } = renderHook(() => useGeolocation({ geolocation: undefined, onFix: vi.fn() }));
    act(() => result.current.locate());
    expect(result.current.state).toEqual({ status: 'unavailable', unsupported: true });
  });

  test('watching: a move over 25 m reloads, a small one does not, and it pauses while hidden', () => {
    const f = fakeGeolocation();
    const onFix = vi.fn();
    const { result } = renderHook(() => useGeolocation({ geolocation: f.geo, onFix, watch: true }));
    act(() => result.current.locate());
    act(() => f.succeed(52.52, 13.405));
    expect(f.mocks.watchPosition).toHaveBeenCalledTimes(1);
    onFix.mockClear();

    act(() => f.move(52.52005, 13.405)); // ~5.6 m
    expect(onFix).not.toHaveBeenCalled();
    act(() => f.move(52.5204, 13.405)); // ~44 m
    expect(onFix).toHaveBeenCalledTimes(1);

    act(() => setVisibility('hidden'));
    expect(f.mocks.clearWatch).toHaveBeenCalled();
    expect(f.watchers.size).toBe(0);
    act(() => setVisibility('visible'));
    expect(f.mocks.watchPosition).toHaveBeenCalledTimes(2);
  });

  test('watching stops when no longer wanted and on unmount', () => {
    const f = fakeGeolocation();
    const { result, rerender, unmount } = renderHook(
      ({ watch }) => useGeolocation({ geolocation: f.geo, onFix: vi.fn(), watch }),
      { initialProps: { watch: true } }
    );
    act(() => result.current.locate());
    act(() => f.succeed(52.52, 13.405));
    expect(f.watchers.size).toBe(1);
    rerender({ watch: false });
    expect(f.watchers.size).toBe(0);
    rerender({ watch: true });
    expect(f.watchers.size).toBe(1);
    unmount();
    expect(f.watchers.size).toBe(0);
  });

  test('a permission revoked while watching is reported as denied', () => {
    const f = fakeGeolocation();
    const { result } = renderHook(() => useGeolocation({ geolocation: f.geo, onFix: vi.fn(), watch: true }));
    act(() => result.current.locate());
    act(() => f.succeed(52.52, 13.405));
    act(() => f.watchFail(1));
    expect(result.current.state.status).toBe('denied');
  });
});
