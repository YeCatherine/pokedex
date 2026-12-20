/**
 * "Use my location" through the browser's Geolocation API (also inside the
 * installed PWA; it needs a secure page, and localhost counts). Nothing is
 * asked until the person presses the button. Every request ends in a state
 * with words for it: never stuck on "Asking…", even when a browser drops a
 * dismissed prompt without calling back.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { metresBetween } from './place';

export type GeoStatus = 'idle' | 'asking' | 'granted' | 'denied' | 'unavailable' | 'timeout';

export interface GeoFix {
  lat: number;
  lng: number;
  /** Metres, as reported by the browser. */
  accuracy: number;
}

export interface GeoState {
  status: GeoStatus;
  fix?: GeoFix;
  /** No Geolocation API here (old browser, or not a secure https page). */
  unsupported?: boolean;
}

export type GeoEvent =
  | { type: 'ask' }
  | { type: 'fix'; fix: GeoFix }
  | { type: 'fail'; code: number }
  | { type: 'unsupported' }
  | { type: 'give-up' };

/** GeolocationPositionError codes. */
const BY_CODE: Record<number, GeoStatus> = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };

export const geoReducer = (state: GeoState, event: GeoEvent): GeoState => {
  switch (event.type) {
    case 'ask':
      return { status: 'asking', fix: state.fix };
    case 'fix':
      return { status: 'granted', fix: event.fix };
    case 'fail':
      return { status: BY_CODE[event.code] ?? 'unavailable' };
    case 'unsupported':
      return { status: 'unavailable', unsupported: true };
    case 'give-up':
      return state.status === 'asking' ? { status: 'timeout' } : state;
  }
};

/** What each state means, in plain words. */
export const GEO_TEXT: Record<GeoStatus | 'unsupported', string> = {
  idle: '',
  asking: 'Asking the browser for your location…',
  granted: 'Using your location.',
  denied:
    'Location is blocked for this site. To use it, allow Location in your browser’s site settings (the icon next to the address), then press “Use my location” again. You can search for a place meanwhile.',
  unavailable: 'Your location could not be found right now. Try again, or search for a place.',
  timeout: 'Finding your location took too long. Try again, or search for a place.',
  unsupported: 'This browser cannot share a location here (it needs a secure https page). Search for a place instead.'
};

export const geoText = (state: GeoState): string => (state.unsupported ? GEO_TEXT.unsupported : GEO_TEXT[state.status]);

/** A move smaller than this while watching does not reload the list. */
export const MOVE_THRESHOLD_M = 25;

interface Options {
  /** Defaults to navigator.geolocation; undefined means the API is missing. */
  geolocation?: Geolocation;
  /** Called with each new fix: after locate(), and while watching after a real move. */
  onFix: (fix: GeoFix) => void;
  /** Keep following the device while the page is visible (only after a granted fix). */
  watch?: boolean;
  timeoutMs?: number;
}

const browserGeolocation = (): Geolocation | undefined => {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return undefined;
  if (typeof window !== 'undefined' && window.isSecureContext === false) return undefined;
  return navigator.geolocation;
};

const toFix = (p: GeolocationPosition): GeoFix => ({
  lat: p.coords.latitude,
  lng: p.coords.longitude,
  accuracy: p.coords.accuracy
});

export function useGeolocation({
  geolocation = browserGeolocation(),
  onFix,
  watch = false,
  timeoutMs = 10000
}: Options) {
  const [state, dispatch] = useReducer(geoReducer, { status: 'idle' });
  const onFixRef = useRef(onFix);
  onFixRef.current = onFix;
  /** The fix the list was last loaded for; watching reloads only after a real move. */
  const last = useRef<GeoFix>();
  const request = useRef(0);
  const guard = useRef<ReturnType<typeof setTimeout>>();

  const locate = useCallback(() => {
    if (!geolocation) {
      dispatch({ type: 'unsupported' });
      return;
    }
    const mine = ++request.current;
    dispatch({ type: 'ask' });
    clearTimeout(guard.current);
    // The browser's own timeout does not run while its prompt is open, and some
    // browsers never call back when the prompt is dismissed: give up ourselves.
    guard.current = setTimeout(() => {
      if (mine === request.current) dispatch({ type: 'give-up' });
    }, timeoutMs + 2000);
    geolocation.getCurrentPosition(
      (p) => {
        if (mine !== request.current) return;
        clearTimeout(guard.current);
        const fix = toFix(p);
        last.current = fix;
        dispatch({ type: 'fix', fix });
        onFixRef.current(fix);
      },
      (e) => {
        if (mine !== request.current) return;
        clearTimeout(guard.current);
        dispatch({ type: 'fail', code: e.code });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 }
    );
  }, [geolocation, timeoutMs]);

  useEffect(() => () => clearTimeout(guard.current), []);

  const granted = state.status === 'granted';
  useEffect(() => {
    if (!watch || !granted || !geolocation) return undefined;
    let id: number | undefined;
    const start = () => {
      if (id !== undefined || document.visibilityState === 'hidden') return;
      id = geolocation.watchPosition(
        (p) => {
          const fix = toFix(p);
          if (last.current && metresBetween(last.current, fix) <= MOVE_THRESHOLD_M) return;
          last.current = fix;
          dispatch({ type: 'fix', fix });
          onFixRef.current(fix);
        },
        // Only a revoked permission matters here; a lost fix keeps the last one.
        (e) => e.code === 1 && dispatch({ type: 'fail', code: 1 }),
        { enableHighAccuracy: true, maximumAge: 15000 }
      );
    };
    const stop = () => {
      if (id === undefined) return;
      geolocation.clearWatch(id);
      id = undefined;
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? stop() : start());
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [watch, granted, geolocation]);

  return { state, locate };
}
