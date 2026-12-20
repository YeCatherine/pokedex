import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

jest.mock('@/services', () => ({
  pokemonListService: {
    get: async () => ({
      data: {
        name: 'Test',
        id: 2,
        types: [],
        stats: [],
        abilities: [],
        moves: [{ move: { name: 'spark' } }],
      },
    }),
    getSpecies: async () => ({ data: {} }),
    getMove: async () => ({
      data: { power: 45, effect_entries: [], learned_by_pokemon: [{ name: 'Related', id: 3 }] },
    }),
    getAll: async () => ({
      data: {
        results: [
          { name: 'Test', url: '/pokemon/2/' },
          { name: 'Zeta', url: '/pokemon/1/' },
        ],
      },
    }),
  },
}));

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

test('renders the catalogue, sorts by name and shows an empty search result', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'homepage' })).toBeInTheDocument();
  const search = await screen.findByPlaceholderText('Pokemon name');
  expect(await screen.findByText('(#2)')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Test.*#2/ })).toHaveAttribute('href', '/pokemon/Test');
  const ids = () => screen.getAllByText(/^\(#\d+\)$/).map((entry) => entry.textContent);
  expect(ids()).toEqual(['(#1)', '(#2)']);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'SortNameAZ' } });
  expect(ids()).toEqual(['(#2)', '(#1)']);
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(await screen.findByRole('status')).toHaveTextContent('No results');
  fireEvent.change(search, { target: { value: 'TEST' } });
  expect(await screen.findByText('(#2)')).toBeInTheDocument();
  expect(screen.queryByText('(#1)')).not.toBeInTheDocument();
});

test('captured route displays the stored card once and falls back to its sprite', async () => {
  window.localStorage.setItem('capturedPokemonList', JSON.stringify([{ name: 'Test', id: 2 }]));
  window.history.replaceState({}, '', '/captured');
  render(<App />);
  expect(await screen.findByText('Captured')).toBeInTheDocument();
  expect(await screen.findByAltText('Zeta')).toBeInTheDocument();
  const image = screen.getByAltText('Test');
  expect(image.getAttribute('src')).toMatch(/official-artwork\/2.png$/);
  fireEvent.error(image);
  expect(image.getAttribute('src')).toMatch(/pokemon\/2.png$/);
});

test('opens a move from details when optional fields are missing', async () => {
  window.history.replaceState({}, '', '/pokemon/Test');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'My name is "Test"' })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('link', { name: 'spark' }));
  expect(await screen.findByRole('heading', { name: '"spark" move' })).toBeInTheDocument();
  expect(await screen.findByAltText('Related')).toBeInTheDocument();
  expect(screen.getByText(/Power-45/)).toBeInTheDocument();
});
