import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RightSidebar from './RightSidebar';

jest.mock('@/services', () => ({
  pokemonListService: {
    getAll: async () => ({
      data: {
        results: [
          { name: 'one', id: 1 },
          { name: 'two', id: 2 },
          { name: 'three', id: 3 },
        ],
      },
    }),
  },
}));

afterEach(() => window.localStorage.clear());

test('shows captured entries and suggests only the uncaptured entry', async () => {
  window.localStorage.setItem(
    'capturedPokemonList',
    JSON.stringify([
      { name: 'one', id: 1 },
      { name: 'two', id: 2 },
    ]),
  );
  render(
    <MemoryRouter>
      <RightSidebar />
    </MemoryRouter>,
  );
  expect(screen.getByText(/Captured/i)).toBeInTheDocument();
  expect(await screen.findByAltText('three')).toBeInTheDocument();
  expect(screen.getAllByAltText('one')).toHaveLength(1);
  expect(screen.getAllByAltText('two')).toHaveLength(1);
});
