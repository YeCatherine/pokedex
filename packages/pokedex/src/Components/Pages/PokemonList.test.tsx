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
    expect(await screen.findByText('fernlynx')).toBeInTheDocument();
    expect(screen.getByText('thornlynx')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});
