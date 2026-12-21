import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchOpsSummary, OpsError } from './api';
import type { OpsSummary } from './types';

export const REFRESH_MS = 5000;
/** The longest a 429 backoff waits before trying again. */
export const MAX_BACKOFF_MS = 60_000;

/**
 * How long to wait after a 429: what Retry-After asks for, else double the
 * last wait (twice the interval the first time); never shorter than the
 * interval, never longer than MAX_BACKOFF_MS.
 */
export const nextBackoff = (previous: number | null, retryAfter: number | undefined, intervalMs: number): number =>
  Math.min(MAX_BACKOFF_MS, Math.max(intervalMs, retryAfter ?? (previous ? previous * 2 : intervalMs * 2)));

/** Why a load failed; the page says it in the chosen language. */
export type OpsProblem = { kind: 'network' | 'shape' | 'failed' } | { kind: 'status'; status: number };

export type OpsState =
  | { status: 'loading' }
  | { status: 'error'; problem: OpsProblem }
  | { status: 'ready'; data: OpsSummary; updatedAt: Date; refreshError: OpsProblem | null };

const problemOf = (error: unknown): OpsProblem =>
  error instanceof OpsError
    ? error.kind === 'status'
      ? { kind: 'status', status: error.status }
      : { kind: error.kind }
    : { kind: 'failed' };

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const isHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/**
 * The Ops summary, refreshed every REFRESH_MS while the tab is visible and
 * auto-refresh is on. Auto-refresh starts off for people who ask for reduced
 * motion (numbers changing on their own is movement too); Refresh now always
 * works. A hidden tab makes no requests and catches up when it is shown.
 *
 * A 429 is the server asking for a break, not a failure: auto-refresh waits
 * (nextBackoff), the last numbers stay without an error, and the page says
 * refreshing is paused. The first answer that succeeds brings back the
 * normal interval.
 */
export function useOpsSummary(base: string, intervalMs = REFRESH_MS) {
  const [state, setState] = useState<OpsState>({ status: 'loading' });
  const [auto, setAuto] = useState(() => !prefersReducedMotion());
  const [hidden, setHidden] = useState(isHidden);
  const [backoffMs, setBackoffMs] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const backoff = useRef<number | null>(null);
  const autoOn = useRef(auto);
  useEffect(() => {
    autoOn.current = auto;
  }, [auto]);

  const setBackoff = useCallback((ms: number | null) => {
    backoff.current = ms;
    setBackoffMs(ms);
  }, []);

  const load = useCallback(async (): Promise<boolean> => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const data = await fetchOpsSummary(base, current.signal);
      if (current.signal.aborted) return false;
      setState({ status: 'ready', data, updatedAt: new Date(), refreshError: null });
      setBackoff(null);
      return true;
    } catch (error) {
      if (current.signal.aborted) return false;
      const problem = problemOf(error);
      const tooMany = error instanceof OpsError && error.status === 429 && autoOn.current;
      if (tooMany) setBackoff(nextBackoff(backoff.current, error.retryAfterMs, intervalMs));
      setState((prev) =>
        prev.status === 'ready' ? { ...prev, refreshError: tooMany ? null : problem } : { status: 'error', problem }
      );
      return false;
    }
  }, [base, intervalMs, setBackoff]);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  useEffect(() => {
    const onVisibility = () => {
      const nowHidden = isHidden();
      setHidden(nowHidden);
      // During a backoff the timer below decides when to ask again.
      if (!nowHidden && auto && backoff.current === null) void load();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [auto, load]);

  const delay = backoffMs ?? intervalMs;
  useEffect(() => {
    if (!auto || hidden) return undefined;
    const id = setInterval(() => void load(), delay);
    return () => clearInterval(id);
  }, [auto, hidden, delay, load]);

  /** backoffMs: how long auto-refresh is waiting after a 429, or null when it runs normally. */
  return { state, auto, setAuto, hidden, backoffMs, refresh: load };
}
