/**
 * The feature pages speak the chosen language, not English under a
 * translated <html lang> (WCAG 3.1.1 / 3.1.2). Each page is rendered inside
 * the real I18nProvider with a saved choice of German or Japanese and read
 * back against that language's dictionary.
 */
import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { I18nProvider } from './I18nProvider';
import { STORAGE_KEY } from './languages';
import { DICTIONARIES, createTranslator } from './translate';
import OpsPage from '../features/ops/OpsPage';
import { summary } from '../features/ops/fixtures';
import RowErrors from '../features/catalogue/RowErrors';
import MappingEditor from '../features/catalogue/MappingEditor';
import FacetPanel from '../features/explore/FacetPanel';
import { finalNote } from '../features/smart-search/agent/agentModel';
import type { CatalogueInfo } from '../features/catalogue/types';
import Compare from '../features/compare/Compare';
import TypeChips from '../Components/UI/TypeChips';
import DescribeAnswer from '../features/describe/AnswerPanel';
import ModelCard from '../features/describe/semantic/ModelCard';
import { AGENT_STREAM_START } from '@pokedex/core';

vi.mock('../config', async () => ({
  ...(await vi.importActual<typeof import('../config')>('../config')),
  OPS_AVAILABLE: true,
  GRAPHQL_URL: 'http://api.test/graphql'
}));
// Creature names are not under test: never fetch the table.
vi.mock('./speciesNames', async () => ({
  ...(await vi.importActual<typeof import('./speciesNames')>('./speciesNames')),
  loadSpeciesNames: () => new Promise(() => undefined)
}));

/** English words that must not appear once German or Japanese is chosen (none is also German). */
const ENGLISH = [
  'Refresh now',
  'Key numbers',
  'Answer time',
  'Search latency by stage',
  'Rows with problems',
  'Left out',
  'How the columns were read',
  'Apply mapping',
  'Habitat',
  'Captured',
  'Four-legged',
  'Comparing',
  'Types',
  'Written answer',
  'Smarter search',
  'Download model'
];

const INFO: CatalogueInfo = {
  id: 'c1',
  name: 'shop',
  rows: 3,
  items: 2,
  skippedRows: 1,
  columns: ['title', 'price'],
  mapping: { id: null, name: 'title', text: [], numeric: ['price'], categorical: [] },
  inferred: true,
  errors: [{ row: 3, column: 'price', message: 'not a number', action: 'skipped' }],
  errorCount: 1,
  buildMs: 1,
  limits: { maxBytes: 1, maxRows: 1, maxColumns: 1, maxCatalogues: 1 }
};

const inLanguage = (language: 'de' | 'ja', ui: React.ReactElement) => {
  window.localStorage.setItem(STORAGE_KEY, language);
  return render(
    <I18nProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </I18nProvider>
  );
};

const noEnglish = (root: HTMLElement) => {
  for (const phrase of ENGLISH) expect(root.textContent).not.toContain(phrase);
};

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe.each(['de', 'ja'] as const)('in %s', (language) => {
  const d = DICTIONARIES[language];

  test('a type list is named in the chosen language', () => {
    inLanguage(language, <TypeChips types={['fire']} />);
    expect(d['types.label']).not.toBe('Types');
    expect(screen.getByRole('list', { name: d['types.label'] })).toBeInTheDocument();
  });

  test('type chips show the type in the chosen language; the hue still keys on the type', () => {
    inLanguage(language, <TypeChips types={['fire', 'water', 'shadow']} />);
    const items = within(screen.getByRole('list', { name: d['types.label'] })).getAllByRole('listitem');
    expect(d['type.fire']).not.toBe('Fire');
    expect(items.map((li) => li.textContent)).toEqual([d['type.fire'], d['type.water'], 'shadow']);
    // Styling and data stay on the English type name.
    expect(items[0].style.getPropertyValue('--type-hue')).toBe('#FB923C');
    expect(items[0]).toHaveAttribute('data-type', 'fire');
    expect(items[0]).toHaveClass('type-chip');
  });

  test('the Ops page is translated and <html lang> matches', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => summary() }))
    );
    const { container } = inLanguage(language, <OpsPage />);
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    expect(document.documentElement.lang).toBe(language);
    expect(screen.getByRole('heading', { level: 1, name: d['nav.ops'] })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d['ops.refreshNow'] })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: d['ops.keyNumbers'] })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: d['ops.tile.answer'] })).toBeInTheDocument();
    const stages = screen.getByRole('table', { name: d['ops.stages'] });
    expect(within(stages).getByRole('rowheader', { name: d['ops.label.retrieval'] })).toBeInTheDocument();
    noEnglish(container);
  });

  test('the catalogue mapping and row problems are translated', () => {
    const { container } = inLanguage(
      language,
      <>
        <MappingEditor info={INFO} canEdit busy={false} onApply={() => undefined} />
        <RowErrors info={INFO} />
      </>
    );
    expect(screen.getByRole('heading', { name: d['mapping.title'] })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d['mapping.apply'] })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: d['rowErrors.title'] })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: d['rowErrors.skippedRow'] })).toBeInTheDocument();
    noEnglish(container);
  });

  test("Explore's facets are translated", () => {
    const counts = {
      type: { fire: 1 },
      color: { red: 1 },
      shape: { quadruped: 1 },
      size: { small: 1 },
      gen: { '1': 1 },
      habitat: { forest: 1 },
      captured: { yes: 1 }
    };
    const values = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Object.keys(v)]));
    const { container } = inLanguage(
      language,
      <FacetPanel values={values as never} counts={counts as never} active={{}} onToggle={() => undefined} />
    );
    expect(screen.getByRole('group', { name: d['facet.gen'] })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: new RegExp(d['shape.quadruped']) })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: new RegExp(d['type.fire']) })).toBeInTheDocument();
    noEnglish(container);
  });

  test('Compare speaks the host language through its translate prop', async () => {
    const { t } = createTranslator(language, d);
    const { container } = render(
      <Compare
        names={['cloudseal']}
        options={['cloudseal', 'fernlynx']}
        load={async (name) => ({
          name,
          types: ['water'],
          stats: [{ name: 'attack', value: 50 }],
          height: 13,
          weight: 337
        })}
        onChange={() => undefined}
        renderCreatureLink={(name, children) => <a href={`/pokemon/${name}`}>{children}</a>}
        translate={t}
      />
    );
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    expect(screen.getByRole('region', { name: d['compare.table'] })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: d['stat.attack'] })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: d['compare.types'] })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: d['compare.addSpecies'] })).toHaveAttribute(
      'placeholder',
      d['compare.search']
    );
    noEnglish(container);
  });

  test("Describe's written answer and model card are translated", () => {
    const { container } = inLanguage(
      language,
      <>
        <DescribeAnswer state={{ status: 'idle' }} onRequest={() => undefined} />
        <ModelCard state={{ status: 'off' }} onInstall={() => undefined} onRemove={() => undefined} />
      </>
    );
    expect(screen.getByRole('heading', { name: d['describe.answer.title'] })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: d['describe.answer.get'] })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: d['model.title'] })).toBeInTheDocument();
    noEnglish(container);
  });

  test("the agent's notes are translated", () => {
    const { t } = createTranslator(language, d);
    const state = {
      ...AGENT_STREAM_START,
      final: { answer: null, answerStatus: 'no-matches' }
    } as unknown as typeof AGENT_STREAM_START;
    expect(finalNote(state, t)).toBe(d['agent.noMatches']);
  });
});
