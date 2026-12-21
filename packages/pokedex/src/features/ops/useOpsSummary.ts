import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchOpsSummary, OpsError } from './api';
import type { OpsSummary } from './types';

export const REFRESH_MS = 5000;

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
 */
export function useOpsSummary(base: string, intervalMs = REFRESH_MS) {
  const [state, setState] = useState<OpsState>({ status: 'loading' });
  const [auto, setAuto] = useState(() => !prefersReducedMotion());
  const [hidden, setHidden] = useState(isHidden);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async (): Promise<boolean> => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const data = await fetchOpsSummary(base, current.signal);
      if (current.signal.aborted) return false;
      setState({ status: 'ready', data, updatedAt: new Date(), refreshError: null });
      return true;
    } catch (error) {
      if (current.signal.aborted) return false;
      const problem = problemOf(error);
      setState((prev) => (prev.status === 'ready' ? { ...prev, refreshError: problem } : { status: 'error', problem }));
      return false;
    }
  }, [base]);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  useEffect(() => {
    const onVisibility = () => {
      const nowHidden = isHidden();
      setHidden(nowHidden);
      if (!nowHidden && auto) void load();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [auto, load]);

  useEffect(() => {
    if (!auto || hidden) return undefined;
    const id = setInterval(() => void load(), intervalMs);
    return () => clearInterval(id);
  }, [auto, hidden, intervalMs, load]);

  return { state, auto, setAuto, hidden, refresh: load };
}
