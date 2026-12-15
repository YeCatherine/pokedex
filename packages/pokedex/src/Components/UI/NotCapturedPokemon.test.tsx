import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Mock, vi } from 'vitest';
import NotCapturedPokemon from './NotCapturedPokemon';
import PokemonListService from '../../Services/PokemonListService';

vi.mock('../../config', async () => ({
  ...(await vi.importActual<typeof import('../../config')>('../../config')),
  RANDOM_SEED: 7
}));
vi.mock('../../Services/PokemonListService', () => ({
  __esModule: true,
  default: { getAll: vi.fn() }
}));

const names = ['fernlynx', 'embermoth', 'cloudseal', 'crystalram', 'ripplet', 'sparkit', 'mossnail', 'galewing'];

const mountSuggestion = async (strict: boolean): Promise<string> => {
  const tree = (
    <MemoryRouter>
      <NotCapturedPokemon/>
    </MemoryRouter>
  );
  const { unmount } = render(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree);
  const title = await screen.findByText((_, el) => !!el && el.classList.contains('pokemon-name'));
  const text = title.textContent || '';
  unmount();
  return text;
};

describe('NotCapturedPokemon with a seed', () => {
  beforeEach(() => {
    window.localStorage.clear();
    (PokemonListService.getAll as Mock).mockResolvedValue({
      data: { results: names.map((name, i) => ({ name, url: `/api/v2/pokemon-species/${i + 1}/` })) }
    });
  });

  test('suggests the same creature on every mount, in StrictMode or not', async () => {
    const first = await mountSuggestion(false);
    expect(names.some((n) => first.includes(n))).toBe(true);
    expect(await mountSuggestion(false)).toBe(first);
    expect(await mountSuggestion(true)).toBe(first);
    expect(await mountSuggestion(true)).toBe(first);
  });
});
