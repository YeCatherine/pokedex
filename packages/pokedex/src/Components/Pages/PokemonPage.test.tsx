import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import PokemonPage from './PokemonPage';
import { loadPokemonDetail, SPECIES_WARNING } from '../../Services/pokedexData';
import { DataError } from '../../Services/DataError';

vi.mock('../../Services/pokedexData', async () => ({
  ...(await vi.importActual<typeof import('../../Services/pokedexData')>('../../Services/pokedexData')),
  loadPokemonDetail: vi.fn()
}));
vi.mock('../UI/EvolutionChain', () => ({ default: () => <div>evolution chain</div> }));

const load = loadPokemonDetail as unknown as ReturnType<typeof vi.fn>;

const POKEMON = {
  id: 27,
  name: 'cloudseal',
  order: '27',
  weight: '337',
  height: '13',
  types: [{ type: { name: 'ice' } }],
  abilities: [{ ability: { name: 'thick-fur' } }],
  moves: [{ move: { name: 'tide-slap' } }],
  stats: [{ stat: { name: 'hp' }, base_stat: '80' }]
};
const SPECIES = { id: 27, name: 'cloudseal', names: [{ language: { name: 'en' }, name: 'Cloudseal' }] };

const renderAt = (name: string) =>
  render(
    <MemoryRouter initialEntries={[`/pokemon/${name}`]}>
      <Routes>
        <Route path="/pokemon/:name" element={<PokemonPage/>}/>
      </Routes>
    </MemoryRouter>
  );

describe('PokemonPage', () => {
  beforeEach(() => {
    load.mockReset();
  });

  test('renders the Pokémon with its translated name', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    expect(await screen.findByRole('heading', { level: 1, name: 'My name is "Cloudseal"' })).toBeInTheDocument();
    expect(screen.getByText('evolution chain')).toBeInTheDocument();
    expect(screen.queryByText(SPECIES_WARNING)).not.toBeInTheDocument();
  });

  test('renders what it has and a warning when the species failed', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: null, warnings: [SPECIES_WARNING] });
    renderAt('cloudseal');
    expect(await screen.findByRole('heading', { level: 1, name: 'My name is "cloudseal"' })).toBeInTheDocument();
    expect(screen.getByText(SPECIES_WARNING)).toBeInTheDocument();
    expect(screen.getByText('tide-slap')).toBeInTheDocument();
    expect(screen.queryByText('evolution chain')).not.toBeInTheDocument();
  });

  test('says so when the Pokémon does not exist', async () => {
    load.mockResolvedValue(null);
    renderAt('nobody');
    expect(await screen.findByRole('heading', { level: 1, name: 'No Pokémon called "nobody"' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the list' })).toBeInTheDocument();
  });

  test('explains a failure and loads again on "Try again"', async () => {
    load.mockRejectedValueOnce(new DataError('unavailable', 'Upstream is unreachable'));
    load.mockResolvedValueOnce({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    expect(await screen.findByRole('heading', { level: 1, name: 'Couldn\'t load "cloudseal"' })).toBeInTheDocument();
    expect(screen.getByText(/not responding right now/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My name is "Cloudseal"' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
