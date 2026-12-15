import { useCallback, useState } from 'react';

/**
 * Light/dark mode for the pokedex brand. The mode lives on <html> as
 * data-forma-theme (the attribute Forma's tokens are scoped by), is dark by
 * default as the contract specifies for this brand, and is remembered per
 * browser. index.html applies the stored mode before the first paint.
 */
export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'pokedex-theme';
export const DEFAULT_THEME: ThemeMode = 'dark';

const isMode = (value: unknown): value is ThemeMode => value === 'dark' || value === 'light';

export const readStoredTheme = (): ThemeMode => {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isMode(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
};

export const applyTheme = (mode: ThemeMode): void => {
  const root = document.documentElement;
  root.setAttribute('data-forma-brand', 'pokedex');
  root.setAttribute('data-forma-theme', mode);
};

/** Current mode and a setter that applies and remembers it. */
export const useTheme = (): [ThemeMode, (mode: ThemeMode) => void] => {
  const [mode, setMode] = useState<ThemeMode>(readStoredTheme);
  const update = useCallback((next: ThemeMode) => {
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the choice then lasts for this page.
    }
    setMode(next);
  }, []);
  return [mode, update];
};
