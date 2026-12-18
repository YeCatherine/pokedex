import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import PokemonPage from './PokemonPage';
import { loadPokemonDetail, SPECIES_WARNING } from '../../Services/pokedexData';
import { DataError } from '../../Services/DataError';
import { useEvolutionChain } from '../../Hooks/useEvolutionChain';

vi.mock('../../Services/pokedexData', async () => ({
  ...(await vi.importActual<typeof import('../../Services/pokedexData')>('../../Services/pokedexData')),
  loadPokemonDetail: vi.fn()
}));
vi.mock('../../Hooks/useEvolutionChain', () => ({ useEvolutionChain: vi.fn() }));
const evolution = useEvolutionChain as unknown as ReturnType<typeof vi.fn>;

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
  stats: [
    { stat: { name: 'hp' }, base_stat: '80' },
    { stat: { name: 'special-attack' }, base_stat: '45' }
  ]
};
const SPECIES = {
  id: 27,
  name: 'cloudseal',
  names: [{ language: { name: 'en' }, name: 'Cloudseal' }],
  evolution_chain: { url: '/api/v2/evolution-chain/10/' }
};
const STAGES = [
  { name: 'pupseal', id: 26, depth: 0, from: undefined, condition: '' },
  { name: 'cloudseal', id: 27, depth: 1, from: 'pupseal', condition: 'Level 18' }
];

const renderAt = (name: string) =>
  render(
    <MemoryRouter initialEntries={[`/pokemon/${name}`]}>
      <Routes>
        <Route path="/pokemon/:name" element={<PokemonPage />} />
      </Routes>
    </MemoryRouter>
  );

describe('PokemonPage', () => {
  beforeEach(() => {
    load.mockReset();
    evolution.mockReset();
    evolution.mockReturnValue({ status: 'ready', stages: STAGES, retry: vi.fn() });
  });

  test('renders the Pokémon with its translated name', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    expect(await screen.findByRole('heading', { level: 1, name: 'Cloudseal' })).toBeInTheDocument();
    expect(evolution).toHaveBeenLastCalledWith('/api/v2/evolution-chain/10/');
    expect(screen.getByRole('region', { name: 'Evolution' })).toBeInTheDocument();
    expect(screen.queryByText(SPECIES_WARNING)).not.toBeInTheDocument();
  });

  test('shows base stats as a table with row headers and a total', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    const table = await screen.findByRole('table', { name: 'Base stats of Cloudseal' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
    ).toEqual(['Stat', 'Value']);
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((th) => th.textContent)
    ).toEqual(['HP', 'Special attack', 'Total']);
    expect(
      within(table)
        .getAllByRole('rowheader')
        .every((th) => th.getAttribute('scope') === 'row')
    ).toBe(true);
    expect(within(table).getByRole('row', { name: 'Total 125' })).toBeInTheDocument();
  });

  test('links to what it evolves from, and marks itself in the explorer', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    await screen.findByRole('heading', { level: 1, name: 'Cloudseal' });
    expect(screen.getByText('Evolves from').querySelector('a')).toHaveAttribute('href', '/pokemon/pupseal');
    const explorer = screen.getByRole('region', { name: 'Evolution' });
    expect(within(explorer).getByText('cloudseal').closest('[aria-current="page"]')).not.toBeNull();
    expect(within(explorer).queryByRole('link', { name: 'cloudseal' })).toBeNull();
    expect(within(explorer).getByText('Level 18')).toBeInTheDocument();
  });

  test('offers a retry when the evolution chain fails', async () => {
    const retry = vi.fn();
    evolution.mockReturnValue({ status: 'error', retry });
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    await screen.findByRole('heading', { level: 1, name: 'Cloudseal' });
    expect(screen.getByText('The evolution chain could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });

  test('on the first page of a visit, Back leads to Explore', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    renderAt('cloudseal');
    await screen.findByRole('heading', { level: 1, name: 'Cloudseal' });
    expect(screen.getByRole('link', { name: 'Back to Explore' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  test('renders what it has and a warning when the species failed', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: null, warnings: [SPECIES_WARNING] });
    renderAt('cloudseal');
    expect(await screen.findByRole('heading', { level: 1, name: 'cloudseal' })).toBeInTheDocument();
    expect(screen.getByText(SPECIES_WARNING)).toBeInTheDocument();
    expect(screen.getByText('tide-slap')).toBeInTheDocument();
    expect(evolution).toHaveBeenLastCalledWith(undefined);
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
    expect(await screen.findByRole('heading', { level: 1, name: 'Cloudseal' })).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
