import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import NotCapturedPokemon from './NotCapturedPokemon';
import IPokemonData from '../../Types/IPokemonData';
import { capture } from '../../shared/data/collection';

vi.mock('../../config', async () => ({
  ...(await vi.importActual<typeof import('../../config')>('../../config')),
  RANDOM_SEED: 7
}));

const names = ['fernlynx', 'embermoth', 'cloudseal', 'crystalram', 'ripplet', 'sparkit', 'mossnail', 'galewing'];
const catalog = names.map((name, i) => ({ id: i + 1, name }) as IPokemonData);

const mountSuggestion = async (strict: boolean, pokemons = catalog): Promise<string> => {
  const tree = (
    <MemoryRouter>
      <NotCapturedPokemon pokemons={pokemons} />
    </MemoryRouter>
  );
  const { unmount } = render(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree);
  const title = await screen.findByRole('heading', { level: 2 });
  const text = title.textContent || '';
  unmount();
  return text;
};

describe('NotCapturedPokemon (spotlight) with a seed', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  test('suggests the same creature on every mount, in StrictMode or not', async () => {
    const first = await mountSuggestion(false);
    expect(names).toContain(first);
    expect(await mountSuggestion(false)).toBe(first);
    expect(await mountSuggestion(true)).toBe(first);
    expect(await mountSuggestion(true)).toBe(first);
  });

  test('never suggests a captured creature', async () => {
    const first = await mountSuggestion(false);
    catalog.filter((p) => p.name !== 'ripplet').forEach((p) => capture(p));
    expect(await mountSuggestion(false)).toBe('ripplet');
    expect(first).not.toBe('');
  });

  test('"Show another" swaps in a different uncaptured creature and announces it', async () => {
    const user = userEvent.setup();
    capture(catalog[0]);
    render(
      <MemoryRouter>
        <NotCapturedPokemon pokemons={catalog} />
      </MemoryRouter>
    );
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const before = (await screen.findByRole('heading', { level: 2 })).textContent || '';
      seen.add(before);
      await user.click(screen.getByRole('button', { name: 'Show another' }));
      const after = screen.getByRole('heading', { level: 2 }).textContent || '';
      expect(after).not.toBe(before);
      expect(after).not.toBe('fernlynx');
      expect(screen.getByText(`Now showing ${after}`)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /View details/ })).toHaveAttribute('href', `/pokemon/${after}`);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  test('has no "Show another" when only one creature is left to catch', async () => {
    catalog.filter((p) => p.name !== 'ripplet').forEach((p) => capture(p));
    render(
      <MemoryRouter>
        <NotCapturedPokemon pokemons={catalog} />
      </MemoryRouter>
    );
    expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('ripplet');
    expect(screen.queryByRole('button', { name: 'Show another' })).not.toBeInTheDocument();
  });

  test('keeps its place with a placeholder while the catalog loads', () => {
    render(
      <MemoryRouter>
        <NotCapturedPokemon pokemons={[]} />
      </MemoryRouter>
    );
    expect(screen.getByLabelText('Spotlight')).toHaveAttribute('aria-busy', 'true');
  });
});
