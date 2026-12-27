import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import BottomNav from '../../shared/layout/BottomNav';
import NavItems from '../../shared/layout/NavItems';
import LanguageSwitcher from '../../i18n/LanguageSwitcher';
import { I18nProvider } from '../../i18n';
import { STORAGE_KEY } from '../../i18n/languages';
import { resetSpeciesNames } from '../../i18n/speciesNames';
import { resetVisualIndex } from '../describe/useVisualIndex';
import MoreMenu from './MoreMenu';
import SmartSearch from './SmartSearch';
import SmartSearchButton from './SmartSearchButton';
import SmartSearchRoute from './SmartSearchRoute';
import { smartSearch } from './store';

// An offline build: no API, so Ask and the agent show their unavailable notes.
vi.mock('../../config', () => ({
  DESKTOP: false,
  ASK_AVAILABLE: false,
  DESCRIBE_ANSWER_AVAILABLE: false,
  CAMERA_AVAILABLE: true,
  CATALOGUE_AVAILABLE: true,
  DROPS_AVAILABLE: false,
  OPS_AVAILABLE: false,
  GRAPHQL_URL: '',
  SPRITE_BASE_URL: '/sprites',
  VISUAL_INDEX_URL: '/visual-index.json'
}));

const INDEX = {
  version: 1,
  source: 'fixtures',
  entries: [
    {
      id: 25,
      name: 'sparkit',
      color: 'yellow',
      shape: 'quadruped',
      habitat: null,
      genus: 'Fox',
      text: '',
      height: 5,
      weight: 50
    }
  ]
};
const NAMES = { version: 1, languages: ['en', 'de'], names: { '25': ['Sparkit', 'Funkfuchs'] } };

const renderShell = () =>
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={['/']}>
        <nav aria-label="Main">
          <NavItems className="nav-list" />
        </nav>
        <SmartSearchButton />
        <MoreMenu language={<LanguageSwitcher />} />
        <SmartSearch />
      </MemoryRouter>
    </I18nProvider>
  );

describe('the shell and Smart search follow the language', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(STORAGE_KEY, 'de');
    resetSpeciesNames();
    resetVisualIndex();
    smartSearch.reset();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve({ ok: true, json: async () => (String(url).includes('species-names') ? NAMES : INDEX) })
      )
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    smartSearch.reset();
  });

  test('nav labels and the search action are in Deutsch', async () => {
    renderShell();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Entdecken' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Sammlung' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Deine Daten' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Intelligente Suche' })).toBeInTheDocument();
  });

  test('the phone bottom bar is labelled in Deutsch', () => {
    render(
      <I18nProvider>
        <MemoryRouter>
          <BottomNav />
        </MemoryRouter>
      </I18nProvider>
    );
    const bar = screen.getByRole('navigation', { name: 'Bereiche' });
    expect(within(bar).getByRole('link', { name: 'Entdecken' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Intelligente Suche' })).toBeInTheDocument();
  });

  test('the ⋮ menu is in Deutsch', async () => {
    renderShell();

    await userEvent.click(screen.getByRole('button', { name: 'Weitere Optionen' }));
    expect(screen.getByRole('group', { name: 'Sprache' })).toBeInTheDocument();
    const theme = screen.getByRole('radiogroup', { name: 'Design' });
    expect(within(theme).getByRole('radio', { name: 'Dunkel' })).toBeInTheDocument();
    expect(within(theme).getByRole('radio', { name: 'Hell' })).toBeInTheDocument();
    expect(within(theme).getByRole('radio', { name: 'System' })).toBeInTheDocument();
  });

  test('the popup: title, modes, field, results and notes are in Deutsch', async () => {
    renderShell();
    await userEvent.click(screen.getByRole('button', { name: 'Intelligente Suche' }));
    const dialog = screen.getByRole('dialog', { name: 'Intelligente Suche' });
    const tabs = within(dialog).getByRole('tablist', { name: 'Suchmodus' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    ).toEqual(['Finden', 'Fragen', 'Beschreiben', 'Agent']);
    const field = within(dialog).getByRole('combobox', { name: 'Pokédex durchsuchen' });
    await userEvent.type(field, 'spark');
    expect(await within(dialog).findByRole('group', { name: 'Arten' })).toBeInTheDocument();
    expect(await within(dialog).findByRole('status')).toHaveTextContent('1 Art für „spark“');
    expect(within(dialog).getByRole('option', { name: /Beschreibe „spark“ nach Aussehen/ })).toBeInTheDocument();

    await userEvent.click(within(tabs).getByRole('tab', { name: 'Fragen' }));
    expect(within(dialog).getByText('Fragen braucht den Pokédex-Dienst')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Schließen' })).toBeInTheDocument();
  });

  test('the deep-link page is in Deutsch', () => {
    render(
      <I18nProvider>
        <MemoryRouter>
          <SmartSearchRoute mode="describe" />
        </MemoryRouter>
      </I18nProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Beschreib es' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Intelligente Suche öffnen' })).toBeInTheDocument();
  });
});
