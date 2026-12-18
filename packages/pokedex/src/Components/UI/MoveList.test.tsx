import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import MoveList, { MOVES_COLLAPSED } from './MoveList';

const moves = (names: string[]) => names.map((name) => ({ move: { name } }));
const renderList = (names: string[]) =>
  render(
    <MemoryRouter>
      <MoveList moves={moves(names)} />
    </MemoryRouter>
  );

describe('MoveList', () => {
  test('lists moves alphabetically, once each, with the count in the heading', () => {
    renderList(['tide-slap', 'quick-dash', 'tide-slap', 'gust-flick']);
    expect(screen.getByRole('heading', { name: 'Moves (3)' })).toBeInTheDocument();
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['gust-flick', 'quick-dash', 'tide-slap']);
    expect(screen.getByRole('link', { name: 'quick-dash' })).toHaveAttribute('href', '/move/quick-dash');
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('collapses a long list behind a disclosure button', async () => {
    const names = Array.from({ length: MOVES_COLLAPSED + 6 }, (_, i) => `move-${String(i).padStart(2, '0')}`);
    renderList(names);
    expect(screen.getAllByRole('link')).toHaveLength(MOVES_COLLAPSED);
    const toggle = screen.getByRole('button', { name: `Show all ${names.length} moves` });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toHaveClass('pokemon-moves');
    await userEvent.click(toggle);
    expect(screen.getAllByRole('link')).toHaveLength(names.length);
    expect(screen.getByRole('button', { name: 'Show fewer moves' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('says so when there are none', () => {
    renderList([]);
    expect(screen.getByText('This species learns no moves.')).toBeInTheDocument();
  });
});
