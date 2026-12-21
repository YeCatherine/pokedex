import { useSyncExternalStore } from 'react';

/** The modes of the Smart search popup. */
export type SmartMode = 'find' | 'ask' | 'describe' | 'agent';

export interface SmartSearchState {
  /** Opened from the toolbar, a shortcut or the bottom bar (routes and ?smart= open it on their own). */
  open: boolean;
  mode: SmartMode;
  /** What the popup starts with when it opens. */
  query: string;
  /** Bumps on every open, so the popup restarts from `query` even when it equals the last one. */
  session: number;
}

let state: SmartSearchState = { open: false, mode: 'find', query: '', session: 0 };
const listeners = new Set<() => void>();

const set = (next: Partial<SmartSearchState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

/**
 * A tiny store shared by the toolbar button, the bottom bar, the shortcuts
 * and the popup itself: they live in different parts of the layout tree.
 */
export const smartSearch = {
  get: (): SmartSearchState => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  open: (options: { mode?: SmartMode; query?: string } = {}) =>
    set({ open: true, mode: options.mode ?? state.mode, query: options.query ?? '', session: state.session + 1 }),
  close: () => set({ open: false }),
  setMode: (mode: SmartMode) => set({ mode }),
  /** Test hook. */
  reset: () => set({ open: false, mode: 'find', query: '', session: 0 })
};

export const useSmartSearchState = (): SmartSearchState =>
  useSyncExternalStore(smartSearch.subscribe, smartSearch.get, smartSearch.get);
