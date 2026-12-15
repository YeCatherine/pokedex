import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import PokemonList from './PokemonList';
import { loadCatalog } from '../../Services/pokedexData';
import { DataError } from '../../Services/DataError';

vi.mock('../../Services/pokedexData', async () => ({
  ...(await vi.importActual<typeof import('../../Services/pokedexData')>('../../Services/pokedexData')),
  loadCatalog: vi.fn()
}));

const load = loadCatalog as unknown as ReturnType<typeof vi.fn>;

/** Names of the cards in the results grid, in order. */
const gridNames = () => screen.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

describe('PokemonList', () => {
  beforeEach(() => {
    window.localStorage.clear();
    load.mockReset();
  });

  test('explains a failed catalog load and retries', async () => {
    load.mockRejectedValueOnce(new DataError('timeout', 'slow'));
    load.mockResolvedValueOnce([
      { id: 1, name: 'fernlynx' },
      { id: 2, name: 'thornlynx' }
    ]);
    render(<MemoryRouter><PokemonList/></MemoryRouter>);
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
    render(<MemoryRouter><PokemonList/></MemoryRouter>);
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
});
