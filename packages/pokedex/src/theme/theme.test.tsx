import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ThemeToggle from './ThemeToggle';
import { readStoredTheme, THEME_STORAGE_KEY } from './theme';

const html = document.documentElement;

describe('theme', () => {
  beforeEach(() => {
    window.localStorage.clear();
    html.removeAttribute('data-forma-theme');
  });

  test('is dark unless light was chosen', () => {
    expect(readStoredTheme()).toBe('dark');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(readStoredTheme()).toBe('light');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(readStoredTheme()).toBe('dark');
  });

  test('the toggle switches the theme on <html> and remembers it', async () => {
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(html).toHaveAttribute('data-forma-brand', 'pokedex');
    expect(html).toHaveAttribute('data-forma-theme', 'light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(html).toHaveAttribute('data-forma-theme', 'dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  test('index.html applies the remembered theme before the app loads', async () => {
    const { readFileSync } = await import('fs');
    const page = readFileSync(`${__dirname}/../../index.html`, 'utf8');
    expect(page).toMatch(/<html lang="en" data-forma-brand="pokedex" data-forma-theme="dark">/);
    const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(script).toBeDefined();
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    new Function(script as string)();
    expect(html).toHaveAttribute('data-forma-theme', 'light');
  });
});
