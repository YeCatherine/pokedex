import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import Compare from './Compare';
import { bestIndexes, listNames } from './compareModel';
import { COMPARE_CONTRACT_VERSION, CompareCreature, namesFromParam, normaliseNames } from '../../contracts/compare';

const creature = (name: string, attack: number): CompareCreature => ({
  name,
  types: ['water'],
  stats: [
    { name: 'hp', value: 50 },
    { name: 'attack', value: attack }
  ],
  height: 10,
  weight: 100
});

const renderCompare = (
  names: string[],
  load: (name: string, signal: AbortSignal) => Promise<CompareCreature | null>,
  onChange = vi.fn()
) =>
  render(
    <Compare
      names={names}
      options={['a', 'b', 'c', 'd']}
      load={load}
      onChange={onChange}
      renderCreatureLink={(name, children) => <a href={`/pokemon/${name}`}>{children}</a>}
    />
  );

describe('compare selection rules (host side of the contract)', () => {
  test('normalises names: lower case, unique, valid, at most three', () => {
    expect(normaliseNames(['A', 'a', 'bad name', '', null, 'b', 'c', 'd'])).toEqual(['a', 'b', 'c']);
    expect(namesFromParam('x,,Y')).toEqual(['x', 'y']);
    expect(namesFromParam(null)).toEqual([]);
    expect(COMPARE_CONTRACT_VERSION).toMatch(/^1\.\d+\.\d+$/);
  });
});

describe('compare model', () => {
  test('marks the highest values, but not a tie between all or a lone value', () => {
    expect(bestIndexes([3, 9, 9])).toEqual([1, 2]);
    expect(bestIndexes([4, 4])).toEqual([]);
    expect(bestIndexes([7, undefined])).toEqual([]);
    expect(bestIndexes([7, undefined, 2])).toEqual([0]);
  });

  test('lists names in words', () => {
    expect(listNames(['a'])).toBe('a');
    expect(listNames(['a', 'b'])).toBe('a and b');
    expect(listNames(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('Compare', () => {
  test('shows a table with the highest value marked in text', async () => {
    renderCompare(['a', 'b'], async (name) => creature(name, name === 'a' ? 80 : 60));
    const table = await screen.findByRole('table', { name: 'Comparing a and b' });
    const attack = await within(table).findByRole('row', { name: /^Attack/ });
    await waitFor(() =>
      expect(
        within(attack)
          .getAllByRole('cell')
          .map((c) => c.textContent)
      ).toEqual(['80(highest)', '60'])
    );
    // A tie between all of them marks nothing.
    const hp = within(table).getByRole('row', { name: /^HP/ });
    expect(within(hp).queryByText('(highest)')).toBeNull();
  });

  test('aborts a removed creature, and its late answer never overwrites a newer one', async () => {
    const calls: Array<{
      name: string;
      resolve: (c: CompareCreature) => void;
      reject: (e: Error) => void;
      signal: AbortSignal;
    }> = [];
    const load = (name: string, signal: AbortSignal) =>
      new Promise<CompareCreature>((resolve, reject) => calls.push({ name, resolve, reject, signal }));
    const view = (names: string[]) => (
      <Compare names={names} options={[]} load={load} onChange={vi.fn()} renderCreatureLink={(_n, c) => c} />
    );
    const { rerender } = render(view(['a', 'b']));
    rerender(view(['a']));
    const firstB = calls.find((c) => c.name === 'b')!;
    expect(firstB.signal.aborted).toBe(true);
    // b comes back before its first request has answered.
    rerender(view(['a', 'b']));
    const secondB = calls.filter((c) => c.name === 'b')[1];
    await act(async () => {
      calls[0].resolve(creature('a', 10));
      secondB.resolve(creature('b', 70));
    });
    await act(async () => firstB.reject(new Error('late failure of the first request')));
    const table = screen.getByRole('table', { name: 'Comparing a and b' });
    expect(within(table).getByRole('row', { name: /^Attack/ }).textContent).toContain('70');
    expect(screen.queryByText(/Couldn.t load/)).toBeNull();
  });

  test('a late success of an earlier request for the same creature is ignored too', async () => {
    const calls: Array<{ name: string; resolve: (c: CompareCreature) => void }> = [];
    const load = (name: string) => new Promise<CompareCreature>((resolve) => calls.push({ name, resolve }));
    const view = (names: string[]) => (
      <Compare names={names} options={[]} load={load} onChange={vi.fn()} renderCreatureLink={(_n, c) => c} />
    );
    const { rerender } = render(view(['b']));
    rerender(view([]));
    rerender(view(['b']));
    await act(async () => calls[1].resolve(creature('b', 70)));
    await act(async () => calls[0].resolve(creature('b', 5)));
    expect(screen.getByRole('row', { name: /^Attack/ }).textContent).toContain('70');
  });

  test('says when a creature is missing or failed, and retries the failed one', async () => {
    const load = vi.fn(async (name: string) => {
      if (name === 'b') return null;
      if (load.mock.calls.filter(([n]) => n === 'c').length === 1) throw new Error('down');
      return creature(name, 1);
    });
    renderCompare(['b', 'c'], load);
    expect(await screen.findByText('Not found')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'c' })).toBeInTheDocument();
  });

  test('adds through the picker until full, and removes', async () => {
    const onChange = vi.fn();
    const { rerender } = renderCompare(['a'], async (name) => creature(name, 1), onChange);
    const user = userEvent.setup();
    await user.type(screen.getByRole('combobox', { name: 'Add a species' }), 'c');
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith(['a', 'c']);
    rerender(
      <Compare
        names={['a', 'b', 'c']}
        options={['a', 'b', 'c', 'd']}
        load={async (n) => creature(n, 1)}
        onChange={onChange}
        renderCreatureLink={(_n, c) => c}
      />
    );
    expect(screen.getByRole('combobox', { name: 'Add a species' })).toBeDisabled();
    // Full: no empty slot is left to click.
    expect(screen.queryByRole('button', { name: 'Add a species' })).not.toBeInTheDocument();
    expect(screen.getByText('Remove one to add another (up to 3).')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove b from the comparison' }));
    expect(onChange).toHaveBeenLastCalledWith(['a', 'c']);
  });

  test('explains an empty comparison', () => {
    renderCompare([], async () => null);
    expect(screen.getByRole('heading', { name: 'Pick species to compare' })).toBeInTheDocument();
  });

  test('an empty slot opens the picker on the species list', async () => {
    const user = userEvent.setup();
    renderCompare(['a'], async (name) => creature(name, 1));
    // One filled place, two empty ones.
    expect(screen.getByRole('list', { name: '1 of 3 places used' })).toBeInTheDocument();
    const empty = screen.getAllByRole('button', { name: 'Add a species' });
    expect(empty).toHaveLength(2);
    await user.click(empty[0]);
    const field = screen.getByRole('combobox', { name: 'Add a species' });
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('aria-expanded', 'true');
    // Already-picked species are not offered.
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['b', 'c', 'd']);
  });
});
