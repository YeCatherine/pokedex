import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import SmartSearch from './SmartSearch';
import SmartSearchButton from './SmartSearchButton';
import { smartSearch } from './store';
import { resetVisualIndex } from '../describe/useVisualIndex';

// An offline build: no API, so Ask has nothing to answer with.
vi.mock('../../config', () => ({
  DESKTOP: false,
  ASK_AVAILABLE: false,
  DESCRIBE_ANSWER_AVAILABLE: false,
  GRAPHQL_URL: '',
  SPRITE_BASE_URL: '/sprites',
  VISUAL_INDEX_URL: '/visual-index.json'
}));

const entry = (id: number, name: string, color: string, shape: string, genus: string) => ({
  id,
  name,
  color,
  shape,
  habitat: null,
  genus,
  text: '',
  height: 5,
  weight: 50
});
const INDEX = {
  version: 1,
  source: 'fixtures',
  entries: [
    entry(25, 'sparkit', 'yellow', 'quadruped', 'Fox'),
    entry(26, 'sparklion', 'yellow', 'quadruped', 'Lion'),
    entry(7, 'ripplet', 'blue', 'fish', 'Fish'),
    entry(160, 'tidewhisk', 'blue', 'fish', 'Whisker')
  ]
};

/** Shows where the router is, so navigation can be asserted. */
const Where: React.FC = () => {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search}</div>;
};

const renderAt = (url = '/') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <SmartSearchButton />
      <input aria-label="Elsewhere" />
      <SmartSearch />
      <Where />
    </MemoryRouter>
  );

const where = () => screen.getByTestId('where').textContent;

describe('Smart search', () => {
  beforeEach(() => {
    resetVisualIndex();
    smartSearch.reset();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => INDEX }))
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  test('opens from the toolbar icon, traps focus, closes on Escape and returns focus', async () => {
    renderAt();
    const button = screen.getByRole('button', { name: 'Smart search' });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K /');
    await userEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Smart search' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const field = within(dialog).getByRole('combobox', { name: 'Search the Pokédex' });
    await waitFor(() => expect(field).toHaveFocus());

    // Tab cycles inside the dialog.
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input, a[href], [tabindex="0"]')
    );
    focusable[focusable.length - 1].focus();
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    field.focus();
    await userEvent.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  test('opens with Ctrl+K, Cmd+K and "/", but "/" typed into a field stays text', async () => {
    renderAt();
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog', { name: 'Smart search' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Meta>}k{/Meta}');
    expect(screen.getByRole('dialog', { name: 'Smart search' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.type(screen.getByRole('textbox', { name: 'Elsewhere' }), 'a/b');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Elsewhere' })).toHaveValue('a/b');

    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard('/');
    expect(screen.getByRole('dialog', { name: 'Smart search' })).toBeInTheDocument();
  });

  test('Find: instant grouped results on this device, arrows move, Enter opens the detail page', async () => {
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Smart search' }));
    const field = screen.getByRole('combobox', { name: 'Search the Pokédex' });
    await userEvent.type(field, 'spark');

    const list = await screen.findByRole('listbox', { name: 'Results' });
    const species = within(list).getByRole('group', { name: 'Species' });
    expect(
      within(species)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([expect.stringContaining('sparkit'), expect.stringContaining('sparklion')]);
    expect(screen.getByRole('status')).toHaveTextContent('2 species for “spark”');

    await userEvent.keyboard('{ArrowDown}');
    const first = within(species).getAllByRole('option')[0];
    expect(field).toHaveAttribute('aria-activedescendant', first.id);
    expect(first).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}');
    expect(where()).toBe('/pokemon/sparkit');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('Find: matches by looks are grouped apart and say why', async () => {
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Smart search' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Search the Pokédex' }), 'blue fish');
    const looks = await screen.findByRole('group', { name: 'By looks' });
    expect(within(looks).getAllByRole('option')).toHaveLength(2);
    expect(looks).toHaveTextContent('blue (colour)');
  });

  test('an /ask deep link opens the popup in Ask mode, and says Ask is unavailable offline', async () => {
    renderAt('/ask?q=fast%20water');
    const dialog = await screen.findByRole('dialog', { name: 'Smart search' });
    expect(within(dialog).getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('searchbox', { name: 'Question' })).toHaveValue('fast water');
    expect(within(dialog).getByText('Ask needs the Pokédex service')).toBeInTheDocument();

    // Closing leaves the deep link for the Explore page.
    await userEvent.keyboard('{Escape}');
    expect(where()).toBe('/');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('a /describe deep link opens Describe pre-filled; a new question goes to the URL', async () => {
    renderAt('/describe?q=blue%20fish');
    const dialog = await screen.findByRole('dialog', { name: 'Smart search' });
    expect(within(dialog).getByRole('tab', { name: 'Describe' })).toHaveAttribute('aria-selected', 'true');
    const box = within(dialog).getByRole('searchbox', { name: 'What does it look like?' });
    expect(box).toHaveValue('blue fish');
    const matches = await within(dialog).findByRole('list', { name: 'Matches' });
    expect(
      within(matches)
        .getAllByRole('link')
        .map((a) => a.textContent)
        .sort()
    ).toEqual(['ripplet', 'tidewhisk']);

    await userEvent.clear(box);
    await userEvent.type(box, 'yellow{Enter}');
    expect(where()).toBe('/describe?q=yellow');
  });

  test('?smart=<query> on any page opens Find pre-filled; closing drops the parameter', async () => {
    renderAt('/collection?smart=spark');
    const field = await screen.findByRole('combobox', { name: 'Search the Pokédex' });
    expect(field).toHaveValue('spark');
    expect(screen.getByRole('tab', { name: 'Find' })).toHaveAttribute('aria-selected', 'true');
    await screen.findByRole('group', { name: 'Species' });
    await userEvent.keyboard('{Escape}');
    expect(where()).toBe('/collection');
  });

  test('modes switch with the arrow keys and keep what was typed', async () => {
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Smart search' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Search the Pokédex' }), 'blue fish');
    const tabs = screen.getByRole('tablist', { name: 'Search mode' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent)
    ).toEqual(['Find', 'Ask', 'Describe', 'Agent']);
    within(tabs).getByRole('tab', { name: 'Find' }).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(within(tabs).getByRole('tab', { name: 'Describe' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('searchbox', { name: 'What does it look like?' })).toHaveValue('blue fish');
    // Opened from the toolbar, the popup does not move the page.
    expect(where()).toBe('/');
  });

  test('offline, the Agent mode says it needs the service instead of failing', async () => {
    renderAt();
    act(() => smartSearch.open({ mode: 'agent', query: 'fastest water' }));
    expect(await screen.findByText('The agent needs the Pokédex service')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/agent/stream'), expect.anything());
  });

  test('an empty Describe question keeps focus in the field', async () => {
    renderAt('/describe');
    await screen.findByRole('dialog', { name: 'Smart search' });
    await userEvent.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(screen.getByRole('searchbox', { name: 'What does it look like?' })).toHaveFocus();
    expect(where()).toBe('/describe');
  });

  test('the store opens the popup from anywhere (the bottom bar uses it)', async () => {
    renderAt();
    act(() => smartSearch.open({ mode: 'describe', query: 'owl' }));
    expect(await screen.findByRole('searchbox', { name: 'What does it look like?' })).toHaveValue('owl');
  });
});
