import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test } from 'vitest';
import MoreMenu from './MoreMenu';
import { THEME_STORAGE_KEY } from '../../theme/theme';

const renderMenu = () =>
  render(
    <>
      <MoreMenu
        language={
          <label>
            Language
            <select defaultValue="en">
              <option value="en">English</option>
              <option value="de">Deutsch</option>
            </select>
          </label>
        }
      />
      <button>Outside</button>
    </>
  );

describe('More options menu', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-forma-theme');
  });

  test('a disclosure: closed by default, opens on click, Escape closes and returns focus', async () => {
    renderMenu();
    const button = screen.getByRole('button', { name: 'More options' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('radiogroup', { name: 'Theme' })).not.toBeInTheDocument();

    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('group', { name: 'Language' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeInTheDocument();
    const theme = screen.getByRole('radiogroup', { name: 'Theme' });
    expect(theme).toBeInTheDocument();

    screen.getByRole('radio', { name: 'Dark' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  test('ArrowDown on the button opens it and moves into it', async () => {
    renderMenu();
    screen.getByRole('button', { name: 'More options' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveFocus();
  });

  // Arrow keys between the native radios are checked in a real browser (e2e/specs/smart-search.spec.ts).
  test('Dark / Light / System: the choice applies and is remembered', async () => {
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement).toHaveAttribute('data-forma-theme', 'light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    await userEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
  });

  test('a click outside closes it', async () => {
    renderMenu();
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: 'Outside' }));
    expect(screen.getByRole('button', { name: 'More options' })).toHaveAttribute('aria-expanded', 'false');
  });
});
