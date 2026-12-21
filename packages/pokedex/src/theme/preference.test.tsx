import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readStoredTheme, readThemePreference, THEME_STORAGE_KEY, useThemePreference } from './theme';

const html = document.documentElement;

/** A controllable prefers-color-scheme. */
const mockScheme = (light: boolean) => {
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return light;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn)
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query)
  );
  return (next: boolean) => {
    light = next;
    listeners.forEach((fn) => fn());
  };
};

const Probe: React.FC = () => {
  const [preference, setPreference] = useThemePreference();
  return (
    <div>
      <p>preference: {preference}</p>
      {(['dark', 'light', 'system'] as const).map((p) => (
        <button key={p} onClick={() => setPreference(p)}>
          {p}
        </button>
      ))}
    </div>
  );
};

describe('theme preference', () => {
  beforeEach(() => {
    window.localStorage.clear();
    html.removeAttribute('data-forma-theme');
  });
  afterEach(() => vi.unstubAllGlobals());

  test('System follows the device and is remembered as "system"', async () => {
    const setScheme = mockScheme(true);
    render(<Probe />);
    await userEvent.click(screen.getByRole('button', { name: 'system' }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    expect(readThemePreference()).toBe('system');
    expect(readStoredTheme()).toBe('light');
    expect(html).toHaveAttribute('data-forma-theme', 'light');
    act(() => setScheme(false));
    expect(html).toHaveAttribute('data-forma-theme', 'dark');
  });

  test('an explicit choice stops following the device', async () => {
    const setScheme = mockScheme(false);
    render(<Probe />);
    await userEvent.click(screen.getByRole('button', { name: 'light' }));
    expect(html).toHaveAttribute('data-forma-theme', 'light');
    act(() => setScheme(false));
    expect(html).toHaveAttribute('data-forma-theme', 'light');
    expect(screen.getByText('preference: light')).toBeInTheDocument();
  });

  test('index.html resolves "system" before the first paint', async () => {
    mockScheme(true);
    const { readFileSync } = await import('fs');
    const page = readFileSync(`${__dirname}/../../index.html`, 'utf8');
    const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system');
    new Function(script as string)();
    expect(html).toHaveAttribute('data-forma-theme', 'light');
  });
});
