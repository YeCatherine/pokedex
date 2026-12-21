import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { I18nProvider } from './I18nProvider';
import { resetSpeciesNames } from './speciesNames';
import { STORAGE_KEY } from './languages';
import LanguageSwitcher from './LanguageSwitcher';
import NotCapturedPokemon from '../features/explore/NotCapturedPokemon';
import PokemonPage from '../features/pokemon/PokemonPage';
import IPokemonData from '../Types/IPokemonData';
import { loadPokemonDetail } from '../shared/data/pokedexData';
import { useEvolutionChain } from '../features/pokemon/useEvolutionChain';

vi.mock('../config', async () => ({
  ...(await vi.importActual<typeof import('../config')>('../config')),
  RANDOM_SEED: 7
}));
vi.mock('../shared/data/pokedexData', async () => ({
  ...(await vi.importActual<typeof import('../shared/data/pokedexData')>('../shared/data/pokedexData')),
  loadPokemonDetail: vi.fn()
}));
vi.mock('../features/pokemon/useEvolutionChain', () => ({ useEvolutionChain: vi.fn() }));
const load = loadPokemonDetail as unknown as ReturnType<typeof vi.fn>;
const evolution = useEvolutionChain as unknown as ReturnType<typeof vi.fn>;

const TABLE = {
  version: 1,
  languages: ['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans'],
  names: {
    '1': ['Cloudseal', 'Wolkenrobbe', 'Phoquenuage', 'Cloudseal', 'Cloudseal', 'クモアザラシ', '구름물범', '云海豹'],
    '2': ['Fernlynx', 'Farnluchs', 'Fernlynx', 'Fernlynx', 'Fernlynx', 'シダリンクス', '고사리스라소니', '蕨猞猁']
  }
};
const catalog = [
  { id: 1, name: 'cloudseal' },
  { id: 2, name: 'fernlynx' }
] as IPokemonData[];

const POKEMON = {
  id: 1,
  name: 'cloudseal',
  weight: '337',
  height: '13',
  types: [{ type: { name: 'water' } }],
  abilities: [{ ability: { name: 'thick-fur' } }],
  moves: [{ move: { name: 'tide-slap' } }],
  stats: [{ stat: { name: 'hp' }, base_stat: '80' }]
};
const SPECIES = {
  id: 1,
  name: 'cloudseal',
  // As PokeAPI: the species carries its own names; the detail heading prefers them.
  names: [
    { language: { name: 'en' }, name: 'Cloudseal' },
    { language: { name: 'de' }, name: 'Wolkenrobbe' }
  ]
};

const shell = (children: React.ReactNode, path = '/') => (
  <I18nProvider>
    <MemoryRouter initialEntries={[path]}>
      <LanguageSwitcher />
      {children}
    </MemoryRouter>
  </I18nProvider>
);

describe('switching the language', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    resetSpeciesNames();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => TABLE }));
    evolution.mockReturnValue({ status: 'ready', stages: [], retry: vi.fn() });
  });
  afterEach(() => vi.unstubAllGlobals());

  test('lists the languages by their native names', () => {
    render(shell(null));
    const select = screen.getByRole('combobox', { name: 'Language' });
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([
      'English',
      'Deutsch',
      'Français',
      'Español',
      'Italiano',
      '日本語',
      '한국어',
      '简体中文'
    ]);
  });

  test('Deutsch changes the spotlight, saves the choice and sets <html lang>', async () => {
    render(shell(<NotCapturedPokemon pokemons={catalog} />));
    expect(await screen.findByRole('link', { name: 'View details' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'Deutsch');

    expect(await screen.findByRole('link', { name: 'Details ansehen' })).toBeInTheDocument();
    expect(screen.getByText('Noch nicht gefangen')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Sprache' })).toHaveValue('de');
    // The creature name comes from the lazily loaded table.
    expect(await screen.findByRole('heading', { level: 2, name: /^(Wolkenrobbe|Farnluchs)$/ })).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  test('English never downloads the names table', async () => {
    render(shell(<NotCapturedPokemon pokemons={catalog} />));
    await screen.findByRole('link', { name: 'View details' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('Deutsch changes the detail heading and labels', async () => {
    load.mockResolvedValue({ pokemon: POKEMON, species: SPECIES, warnings: [] });
    render(
      shell(
        <Routes>
          <Route path="/pokemon/:name" element={<PokemonPage />} />
        </Routes>,
        '/pokemon/cloudseal'
      )
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Cloudseal' })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'de');

    expect(await screen.findByRole('heading', { level: 1, name: 'Wolkenrobbe' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Basiswerte' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Basiswerte von Wolkenrobbe' })).toBeInTheDocument();
    expect(screen.getByText('1,3 m')).toBeInTheDocument();
  });

  test('a saved language is used on the next visit', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'ja');
    render(shell(<NotCapturedPokemon pokemons={catalog} />));
    expect(await screen.findByRole('link', { name: '詳しく見る' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '言語' })).toHaveValue('ja');
    expect(document.documentElement.lang).toBe('ja');
    expect(await screen.findByRole('heading', { level: 2, name: /^(クモアザラシ|シダリンクス)$/ })).toBeInTheDocument();
  });
});
