import { useCallback, useEffect, useState } from 'react';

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

/** What the person chose: a mode, or "system" to follow the device. */
export type ThemePreference = ThemeMode | 'system';

const LIGHT_QUERY = '(prefers-color-scheme: light)';

/** The device's colour scheme; dark where it cannot be read. */
export const systemTheme = (): ThemeMode =>
  typeof window.matchMedia === 'function' && window.matchMedia(LIGHT_QUERY).matches ? 'light' : 'dark';

export const resolveTheme = (preference: ThemePreference): ThemeMode =>
  preference === 'system' ? systemTheme() : preference;

export const readThemePreference = (): ThemePreference => {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'system' || isMode(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
};

/** The mode in effect: the remembered one, or the device's under "system". */
export const readStoredTheme = (): ThemeMode => resolveTheme(readThemePreference());

const remember = (value: ThemePreference) => {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for this page.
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
    remember(next);
    setMode(next);
  }, []);
  return [mode, update];
};

/**
 * Dark, Light or System, as the options menu offers them. Under System the
 * theme follows the device, also when it changes while the page is open.
 */
export const useThemePreference = (): [ThemePreference, (preference: ThemePreference) => void] => {
  const [preference, setPreference] = useState<ThemePreference>(readThemePreference);
  useEffect(() => {
    if (preference !== 'system' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(LIGHT_QUERY);
    const follow = () => applyTheme(systemTheme());
    query.addEventListener?.('change', follow);
    return () => query.removeEventListener?.('change', follow);
  }, [preference]);
  const update = useCallback((next: ThemePreference) => {
    applyTheme(resolveTheme(next));
    remember(next);
    setPreference(next);
  }, []);
  return [preference, update];
};
