import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import PokemonList, { PAGE_SIZE } from './PokemonList';
import { loadCardTypes, loadCatalog } from '../../shared/data/pokedexData';
import { DataError } from '@pokedex/core';

vi.mock('../../shared/data/pokedexData', async () => ({
  ...(await vi.importActual<typeof import('../../shared/data/pokedexData')>('../../shared/data/pokedexData')),
  loadCatalog: vi.fn(),
  loadCardTypes: vi.fn()
}));

const load = loadCatalog as unknown as ReturnType<typeof vi.fn>;
const loadTypes = loadCardTypes as unknown as ReturnType<typeof vi.fn>;

/** Names of the cards in the results grid, in order. */
const gridNames = () => screen.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

describe('PokemonList', () => {
  beforeEach(() => {
    window.localStorage.clear();
    load.mockReset();
    loadTypes.mockReset();
    loadTypes.mockResolvedValue({});
  });

  test('explains a failed catalog load and retries', async () => {
    load.mockRejectedValueOnce(new DataError('timeout', 'slow'));
    load.mockResolvedValueOnce([
      { id: 1, name: 'fernlynx' },
      { id: 2, name: 'thornlynx' }
    ]);
    render(
      <MemoryRouter>
        <PokemonList />
      </MemoryRouter>
    );
    expect(await screen.findByRole('heading', { name: "Couldn't load the Pokédex" })).toBeInTheDocument();
    expect(screen.getByText(/took too long/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'fernlynx' })).toBeInTheDocument();
    expect(gridNames()).toEqual(['fernlynx', 'thornlynx']);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  test('searches by name or number and explains an empty result', async () => {
    load.mockResolvedValue([
      { id: 1, name: 'fernlynx' },
      { id: 2, name: 'thornlynx' },
      { id: 27, name: 'cloudseal' }
    ]);
    render(
      <MemoryRouter>
        <PokemonList />
      </MemoryRouter>
    );
    await screen.findByRole('link', { name: 'cloudseal' });
    const search = screen.getByRole('searchbox', { name: 'Search species' });
    await userEvent.type(search, 'LYNX');
    expect(gridNames()).toEqual(['fernlynx', 'thornlynx']);
    await userEvent.clear(search);
    await userEvent.type(search, '#027');
    expect(gridNames()).toEqual(['cloudseal']);
    await userEvent.clear(search);
    await userEvent.type(search, 'nobody');
    expect(screen.getByRole('heading', { name: 'No species match "nobody"' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(gridNames()).toHaveLength(3);
  });

  describe('filters in the URL', () => {
    const CATALOG = [
      { id: 1, name: 'fernlynx' },
      { id: 2, name: 'thornlynx' },
      { id: 3, name: 'grovelynx' },
      { id: 27, name: 'cloudseal' }
    ];
    let location = '';
    const LocationProbe = () => {
      const current = useLocation();
      location = current.pathname + current.search;
      return null;
    };
    const renderAt = (url: string) =>
      render(
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route
              path="/"
              element={
                <>
                  <PokemonList />
                  <LocationProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      );

    beforeEach(() => load.mockResolvedValue(CATALOG));

    test('restores search and sort from the URL', async () => {
      renderAt('/?q=lynx&sort=name-desc');
      await screen.findByRole('link', { name: 'thornlynx' });
      expect(screen.getByRole('searchbox', { name: 'Search species' })).toHaveValue('lynx');
      expect(screen.getByLabelText('Sort')).toHaveValue('name-desc');
      expect(gridNames()).toEqual(['thornlynx', 'grovelynx', 'fernlynx']);
    });

    test('writes search and sort to the URL, leaving defaults out', async () => {
      renderAt('/');
      await screen.findByRole('link', { name: 'cloudseal' });
      await userEvent.type(screen.getByRole('searchbox', { name: 'Search species' }), 'lynx');
      expect(location).toBe('/?q=lynx');
      await userEvent.selectOptions(screen.getByLabelText('Sort'), 'number-desc');
      expect(location).toBe('/?q=lynx&sort=number-desc');
      await userEvent.clear(screen.getByRole('searchbox', { name: 'Search species' }));
      await userEvent.selectOptions(screen.getByLabelText('Sort'), 'number');
      expect(location).toBe('/');
    });

    test('hides the spotlight while a search is active, so results come first', async () => {
      renderAt('/?q=lynx');
      await screen.findByRole('link', { name: 'thornlynx' });
      expect(screen.queryByRole('region', { name: /spotlight/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'View details' })).not.toBeInTheDocument();
      await userEvent.clear(screen.getByRole('searchbox', { name: 'Search species' }));
      expect(screen.getByRole('link', { name: 'View details' })).toBeInTheDocument();
    });

    test('ignores an unknown sort', async () => {
      renderAt('/?sort=bogus');
      await screen.findByRole('link', { name: 'cloudseal' });
      expect(screen.getByLabelText('Sort')).toHaveValue('number');
      expect(gridNames()).toEqual(['fernlynx', 'thornlynx', 'grovelynx', 'cloudseal']);
    });
  });

  describe('card types', () => {
    type Pending = { names: string[]; signal: AbortSignal; resolve: (types: Record<string, string[]>) => void };
    let pending: Pending[];
    const chipsOf = (name: string) =>
      Array.from(screen.getByRole('link', { name }).closest('article')!.querySelectorAll('.type-chip')).map(
        (chip) => chip.textContent
      );

    beforeEach(() => {
      pending = [];
      loadTypes.mockImplementation(
        (names: string[], signal: AbortSignal) => new Promise((resolve) => pending.push({ names, signal, resolve }))
      );
    });

    test('loads the types of the visible cards and shows them', async () => {
      load.mockResolvedValue([
        { id: 1, name: 'fernlynx' },
        { id: 27, name: 'cloudseal' }
      ]);
      render(
        <MemoryRouter>
          <PokemonList />
        </MemoryRouter>
      );
      await screen.findByRole('link', { name: 'cloudseal' });
      await waitFor(() => expect(pending).toHaveLength(2)); // the grid and the spotlight
      const grid = pending.find((p) => p.names.length === 2)!;
      expect(grid.names).toEqual(['fernlynx', 'cloudseal']);
      await act(async () => grid.resolve({ fernlynx: ['forest', 'earth'], cloudseal: ['cloud'] }));
      expect(chipsOf('fernlynx')).toEqual(['forest', 'earth']);
      expect(chipsOf('cloudseal')).toEqual(['cloud']);
    });

    test('cancels the request for an old search and never shows its late answer', async () => {
      load.mockResolvedValue([
        { id: 1, name: 'fernlynx' },
        { id: 2, name: 'thornlynx' },
        { id: 27, name: 'cloudseal' }
      ]);
      render(
        <MemoryRouter>
          <PokemonList />
        </MemoryRouter>
      );
      await screen.findByRole('link', { name: 'cloudseal' });
      // Wait for both initial requests (grid and spotlight); typing changes only the grid's.
      await waitFor(() => expect(pending).toHaveLength(2));
      const first = pending.find((p) => p.names.length === 3)!;
      const before = pending.length;
      await userEvent.type(screen.getByRole('searchbox', { name: 'Search species' }), 'fern');
      expect(first.signal.aborted).toBe(true);
      await waitFor(() => expect(pending.length).toBe(before + 1)); // one request for the settled query, not one per key
      const second = pending[pending.length - 1];
      expect(second.names).toEqual(['fernlynx']);
      expect(second.signal.aborted).toBe(false);
      await act(async () => second.resolve({ fernlynx: ['forest'] }));
      // The superseded request answers last, with different data: it must not render.
      await act(async () => first.resolve({ fernlynx: ['stale'], thornlynx: ['stale'], cloudseal: ['stale'] }));
      expect(chipsOf('fernlynx')).toEqual(['forest']);
      expect(screen.queryByText('stale')).not.toBeInTheDocument();
    });

    test('cancels on unmount', async () => {
      load.mockResolvedValue([{ id: 1, name: 'fernlynx' }]);
      const { unmount } = render(
        <MemoryRouter>
          <PokemonList />
        </MemoryRouter>
      );
      await screen.findByRole('link', { name: 'fernlynx' });
      await waitFor(() => expect(pending.length).toBeGreaterThan(0));
      expect(pending.some((p) => p.signal.aborted)).toBe(false);
      unmount();
      expect(pending.every((p) => p.signal.aborted)).toBe(true);
    });
  });

  test('shows a page of cards at a time', async () => {
    load.mockResolvedValue(Array.from({ length: PAGE_SIZE + 5 }, (_, i) => ({ id: i + 1, name: `creature-${i + 1}` })));
    render(
      <MemoryRouter>
        <PokemonList />
      </MemoryRouter>
    );
    await screen.findByRole('link', { name: 'creature-1' });
    expect(gridNames()).toHaveLength(PAGE_SIZE);
    await userEvent.click(screen.getByRole('button', { name: `Show more (5 left)` }));
    expect(gridNames()).toHaveLength(PAGE_SIZE + 5);
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
  });
});
