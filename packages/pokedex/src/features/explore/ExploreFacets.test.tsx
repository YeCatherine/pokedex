/**
 * Explore's smart faceted search, end to end inside the page: the visual
 * index is a small in-memory catalogue, everything else is the real page
 * (URL state, @pokedex/core's engine, chips, the facet panel and the sheet).
 */
import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import type { VisualEntry } from '@pokedex/core';
import PokemonList from '../../Components/Pages/PokemonList';
import { loadCardTypes, loadCatalog } from '../../Services/pokedexData';
import { toggleCapture } from '../../Services/collection';

const ENTRIES: VisualEntry[] = [
  {
    id: 1,
    name: 'fernlynx',
    color: 'green',
    shape: 'quadruped',
    habitat: 'forest',
    genus: 'Lynx',
    text: '',
    height: 5,
    weight: 1,
    types: ['grass']
  },
  {
    id: 4,
    name: 'cindercub',
    color: 'red',
    shape: 'quadruped',
    habitat: null,
    genus: 'Puppy',
    text: '',
    height: 6,
    weight: 1,
    types: ['fire']
  },
  {
    id: 7,
    name: 'ripplet',
    color: 'blue',
    shape: 'fish',
    habitat: 'sea',
    genus: 'Fish',
    text: '',
    height: 3,
    weight: 1,
    types: ['water']
  },
  {
    id: 21,
    name: 'sparkit',
    color: 'yellow',
    shape: 'quadruped',
    habitat: 'forest',
    genus: 'Mouse',
    text: '',
    height: 4,
    weight: 1,
    types: ['electric']
  },
  {
    id: 77,
    name: 'voltbug',
    color: 'yellow',
    shape: 'bug-wings',
    habitat: null,
    genus: 'Beetle',
    text: '',
    height: 2,
    weight: 1,
    types: ['electric', 'bug']
  },
  {
    id: 160,
    name: 'tidewhisk',
    color: 'blue',
    shape: 'fish',
    habitat: 'sea',
    genus: 'Whisker',
    text: '',
    height: 30,
    weight: 1,
    types: ['water']
  }
];

vi.mock('../describe/useVisualIndex', () => ({
  default: () => ({ status: 'ready', index: { version: 1, source: 'test', entries: ENTRIES } })
}));

vi.mock('../../Services/pokedexData', async () => ({
  ...(await vi.importActual<typeof import('../../Services/pokedexData')>('../../Services/pokedexData')),
  loadCatalog: vi.fn(),
  loadCardTypes: vi.fn()
}));

const load = loadCatalog as unknown as ReturnType<typeof vi.fn>;
const loadTypes = loadCardTypes as unknown as ReturnType<typeof vi.fn>;

const gridNames = () => screen.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
const searchBox = () => screen.getByRole('searchbox', { name: 'Search species' });
const facets = () => screen.getByRole('complementary', { name: 'Filters' });

let location = '';
const LocationProbe = () => {
  const current = useLocation();
  location = decodeURIComponent((current.pathname + current.search).replace(/\+/g, ' '));
  return null;
};

const renderAt = async (url = '/') => {
  const view = render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/"
          element={
            <>
              <PokemonList />
              <LocationProbe />
            </>
          }
        />
        <Route path="/pokemon/:name" element={<p>detail</p>} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findAllByRole('heading', { level: 3 });
  return view;
};

describe('Explore smart faceted search', () => {
  beforeEach(() => {
    window.localStorage.clear();
    load.mockReset();
    loadTypes.mockReset();
    loadTypes.mockResolvedValue({});
    load.mockResolvedValue(ENTRIES.map(({ id, name }) => ({ id, name })));
  });

  test('facet counts are disjunctive: each facet ignores its own selection', async () => {
    await renderAt('/');
    const panel = facets();
    // Nothing selected: every type counts every species.
    expect(within(panel).getByRole('checkbox', { name: 'Electric 2' })).not.toBeChecked();
    expect(within(panel).getByRole('checkbox', { name: 'Water 2' })).toBeInTheDocument();
    expect(within(panel).getByRole('checkbox', { name: 'Yellow 2' })).toBeInTheDocument();

    await userEvent.click(within(panel).getByRole('checkbox', { name: 'Yellow 2' }));
    expect(location).toBe('/?color=yellow');
    expect(gridNames()).toEqual(['sparkit', 'voltbug']);
    // Type counts now apply the colour: only electric and bug remain…
    expect(within(panel).getByRole('checkbox', { name: 'Electric 2' })).toBeInTheDocument();
    expect(within(panel).getByRole('checkbox', { name: 'Bug 1' })).toBeInTheDocument();
    expect(within(panel).queryByRole('checkbox', { name: /^Water/ })).not.toBeInTheDocument();
    // …while colour counts ignore the colour selection, so Blue can still be added.
    expect(within(panel).getByRole('checkbox', { name: 'Blue 2' })).toBeInTheDocument();

    await userEvent.click(within(panel).getByRole('checkbox', { name: 'Blue 2' }));
    expect(location).toBe('/?color=yellow,blue');
    expect(gridNames()).toEqual(['ripplet', 'sparkit', 'voltbug', 'tidewhisk']);
  });

  test('facets restore from the URL, AND across facets, and a chip removes one', async () => {
    // Sparkit is electric but 0.4 m, so "small": not in.
    await renderAt('/?type=water,electric&size=tiny');
    expect(gridNames()).toEqual(['ripplet', 'voltbug']);
    expect(within(facets()).getByRole('checkbox', { name: /^Water/ })).toBeChecked();
    expect(within(facets()).getByRole('checkbox', { name: /^Tiny/ })).toBeChecked();
    const chips = screen.getByRole('group', { name: 'Active filters' });
    await userEvent.click(within(chips).getByRole('button', { name: 'Remove Type: Water' }));
    expect(location).toBe('/?type=electric&size=tiny');
    expect(gridNames()).toEqual(['voltbug']);
    await userEvent.click(within(chips).getByRole('button', { name: 'Clear all' }));
    expect(location).toBe('/');
    expect(gridNames()).toHaveLength(6);
  });

  test('the query is understood as removable facets; remaining words rank', async () => {
    await renderAt('/');
    await userEvent.type(searchBox(), 'lightning mouse-like creature');
    const chips = screen.getByRole('group', { name: 'Active filters' });
    expect(within(chips).getByText('Understood as:')).toBeInTheDocument();
    expect(within(chips).getByText('Type: Electric')).toBeInTheDocument();
    expect(within(chips).getByText('Looks like: mouse')).toBeInTheDocument();
    expect(gridNames()).toEqual(['sparkit']);
    // The interpreted type is shown as ticked in the panel.
    expect(within(facets()).getByRole('checkbox', { name: /^Electric/ })).toBeChecked();
    expect(screen.getByLabelText('Sort')).toHaveValue('relevance');

    await userEvent.click(within(chips).getByRole('button', { name: 'Remove Type: Electric' }));
    expect(searchBox()).toHaveValue('mouse-like creature');
    expect(location).toBe('/?q=mouse-like creature');
    expect(screen.queryByText('Type: Electric')).not.toBeInTheDocument();
  });

  test('unticking an interpreted value removes its words from the query', async () => {
    await renderAt('/?q=yellow%20mouse');
    expect(gridNames()).toEqual(['sparkit']);
    await userEvent.click(within(facets()).getByRole('checkbox', { name: /^Yellow/ }));
    expect(searchBox()).toHaveValue('mouse');
  });

  test('a number still jumps to the species, and names still match by prefix', async () => {
    await renderAt('/?q=%23160');
    expect(gridNames()).toEqual(['tidewhisk']);
    await userEvent.clear(searchBox());
    await userEvent.type(searchBox(), 'rip');
    expect(gridNames()).toEqual(['ripplet']);
  });

  test('Captured comes from the collection', async () => {
    act(() => toggleCapture({ name: 'tidewhisk', id: 160 }));
    await renderAt('/?captured=yes');
    expect(gridNames()).toEqual(['tidewhisk']);
    expect(within(facets()).getByRole('checkbox', { name: 'Not captured 5' })).not.toBeChecked();
  });

  test('announces the count politely once the results settle', async () => {
    await renderAt('/');
    const status = screen.getAllByRole('status').find((el) => el.getAttribute('aria-live') === 'polite')!;
    await waitFor(() => expect(status).toHaveTextContent('6 species'));
    await userEvent.type(searchBox(), 'water');
    await waitFor(() => expect(status).toHaveTextContent('2 species'));
  });

  test('on a phone, Filters opens a sheet that traps focus, closes on Escape and returns focus', async () => {
    await renderAt('/?gen=1');
    const button = screen.getByRole('button', { name: 'Filters (1)' });
    await userEvent.click(button);
    const sheet = await screen.findByRole('dialog', { name: 'Filters' });
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(sheet.contains(document.activeElement)).toBe(true);
    await userEvent.click(within(sheet).getByRole('checkbox', { name: /^Fire/ }));
    expect(location).toBe('/?gen=1&type=fire');
    expect(within(sheet).getByRole('button', { name: 'Show 1 species' })).toBeInTheDocument();
    // Tab cycles inside the sheet.
    for (let i = 0; i < 30; i++) {
      await userEvent.tab();
      expect(sheet.contains(document.activeElement)).toBe(true);
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toHaveFocus();
  });

  test('keeps the trailing slash under a basename, so a reload keeps the filters', async () => {
    // The router writes the root as "/pokedex?…"; hosts redirect "/pokedex" to "/pokedex/" and drop the query.
    window.history.replaceState(null, '', '/pokedex/');
    render(
      <BrowserRouter basename="/pokedex">
        <PokemonList />
      </BrowserRouter>
    );
    await screen.findAllByRole('heading', { level: 3 });
    await userEvent.click(within(facets()).getByRole('checkbox', { name: /^Blue/ }));
    expect(window.location.pathname + window.location.search).toBe('/pokedex/?color=blue');
    await userEvent.type(searchBox(), 'fish');
    expect(window.location.pathname + window.location.search).toBe('/pokedex/?color=blue&q=fish');
    window.history.replaceState(null, '', '/');
  });

  test('"Ask AI" hands the query to the Smart search popup through ?smart=, keeping the filters', async () => {
    await renderAt('/?q=yellow%20mouse&gen=1');
    expect(screen.queryByRole('heading', { name: /AI answer/ })).not.toBeInTheDocument();
    const ask = screen.getByRole('link', { name: 'Ask AI about “yellow mouse”' });
    expect(ask).toHaveAttribute('href', '/?q=yellow+mouse&gen=1&smart=yellow+mouse');
    await userEvent.click(ask);
    expect(location).toBe('/?q=yellow mouse&gen=1&smart=yellow mouse');
    // A number is a jump, not a question.
    await userEvent.clear(searchBox());
    await userEvent.type(searchBox(), '#7');
    expect(screen.queryByRole('link', { name: /Ask AI/ })).not.toBeInTheDocument();
  });
});
