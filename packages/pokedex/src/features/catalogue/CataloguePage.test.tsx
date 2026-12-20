import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import CataloguePage from './CataloguePage';

vi.mock('../../config', () => ({
  CATALOGUE_AVAILABLE: true,
  GRAPHQL_URL: 'http://api.test/graphql'
}));

const info = (over: Record<string, unknown> = {}) => ({
  id: 'c0123456789abcde',
  name: 'outdoor-gear',
  rows: 60,
  items: 60,
  skippedRows: 0,
  columns: ['sku', 'name', 'category', 'price_eur', 'description'],
  mapping: { id: 'sku', name: 'name', text: ['description'], numeric: ['price_eur'], categorical: ['category'] },
  inferred: true,
  errors: [],
  errorCount: 0,
  buildMs: 40,
  limits: { maxBytes: 1000000, maxRows: 5000, maxColumns: 40, maxCatalogues: 8 },
  ...over
});
const hits = {
  catalogueId: 'c0123456789abcde',
  hits: [
    { id: 'TN-101', name: 'Tarnfell Hollow 1', score: 0, why: [], fields: { category: 'tent', price_eur: 189 } },
    { id: 'TN-104', name: 'Lowmoss Meadow 3', score: 0, why: [], fields: { category: 'tent', price_eur: 159 } }
  ],
  filter: {
    text: '',
    names: [],
    categories: [{ column: 'category', values: ['tent'] }],
    ranges: [{ column: 'price_eur', min: null, max: 200 }],
    sortBy: null,
    descending: true
  },
  facets: [],
  answer: null,
  answerStatus: 'pending',
  traceId: 'a'.repeat(32)
};

const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

/** fetch for the JSON routes, plus a stream the test writes to for /search/stream. */
function server(routes: Record<string, () => ReturnType<typeof json>>) {
  const encoder = new TextEncoder();
  let push!: ReadableStreamDefaultController<Uint8Array>;
  let signal: AbortSignal | undefined;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (push = c) });
  const fetchMock = vi.fn(async (url: string, init: { method?: string; body?: string; signal?: AbortSignal }) => {
    if (url.endsWith('/search/stream')) {
      signal = init.signal;
      signal?.addEventListener('abort', () => push.error(new DOMException('aborted', 'AbortError')));
      return { ok: true, status: 200, body };
    }
    const key = `${init.method ?? 'GET'} ${url.replace('http://api.test', '')}`;
    if (!routes[key]) throw new Error(`unexpected ${key}`);
    return routes[key]();
  });
  const send = (event: string, data: unknown) =>
    act(async () => push.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)));
  return { fetchMock, send, aborted: () => Boolean(signal?.aborted) };
}

const renderAt = (url = '/data') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <CataloguePage />
    </MemoryRouter>
  );

const sent = (mock: ReturnType<typeof server>['fetchMock'], key: string) => {
  const [method, path] = key.split(' ');
  const call = mock.mock.calls.find(([url, init]) => (init.method ?? 'GET') === method && String(url).endsWith(path));
  return call ? JSON.parse(call[1].body as string) : undefined;
};

describe('Your data (bring your own catalogue)', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('uploads a chosen file, shows how it was read and moves focus to the summary', async () => {
    const s = server({ 'POST /catalogues': () => json(201, info()) });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt();
    const file = new File(['sku,name\nA,Tent\n'], 'my-shop.csv', { type: 'text/csv' });
    await userEvent.upload(screen.getByLabelText('CSV or JSON file'), file);
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'outdoor-gear' })).toHaveFocus();
    expect(sent(s.fetchMock, 'POST /catalogues')).toEqual({
      name: 'my-shop',
      content: 'sku,name\nA,Tent\n',
      format: 'csv'
    });
    expect(screen.getByText('60 rows, 60 searchable, no problems.')).toBeInTheDocument();
    expect(screen.getByLabelText('Role of column price_eur')).toHaveValue('numeric');
    expect(screen.getByLabelText('Role of column sku')).toHaveValue('id');
    expect(screen.queryByRole('heading', { name: 'Rows with problems' })).not.toBeInTheDocument();
  });

  test('lists each problem row and what was done with it', async () => {
    const errors = [
      { row: 2, column: 'name', message: 'The name is missing.', action: 'skipped' },
      { row: 3, column: 'weight_kg', message: "'about 0.1' is not a number; left empty.", action: 'kept' }
    ];
    const s = server({
      'POST /catalogues': () => json(201, info({ rows: 6, items: 5, skippedRows: 1, errors, errorCount: 2 }))
    });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt();
    await userEvent.upload(screen.getByLabelText('CSV or JSON file'), new File(['x'], 'broken.csv'));
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    const table = await screen.findByRole('table', { name: 'Problems by row' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      '2nameThe name is missing.Left out',
      "3weight_kg'about 0.1' is not a number; left empty.Kept"
    ]);
    expect(screen.getByText('6 rows, 5 searchable, 2 problems (listed below).')).toBeInTheDocument();
  });

  test('refuses a file over the limit without sending it, and shows the server’s reasons', async () => {
    const s = server({
      'POST /catalogues': () => json(422, { code: 'no_name_column', message: 'No column looks like a name.' })
    });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt();
    const big = new File(['x'], 'huge.csv');
    Object.defineProperty(big, 'size', { value: 1_000_001 });
    await userEvent.upload(screen.getByLabelText('CSV or JSON file'), big);
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The file is 1,000,001 bytes; the limit is 1,000,000 bytes.'
    );
    expect(s.fetchMock).not.toHaveBeenCalled();
    await userEvent.upload(screen.getByLabelText('CSV or JSON file'), new File(['price\n1\n'], 'prices.csv'));
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No column looks like a name.'));
  });

  test('the edited mapping is sent with the same file; a mapping without a name is refused', async () => {
    const s = server({ 'POST /catalogues': () => json(201, info()) });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt();
    await userEvent.upload(screen.getByLabelText('CSV or JSON file'), new File(['data'], 'shop.json'));
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await screen.findByLabelText('Role of column category');
    await userEvent.selectOptions(screen.getByLabelText('Role of column category'), 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Apply mapping' }));
    await waitFor(() => expect(s.fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(s.fetchMock.mock.calls[1][1].body as string)).toEqual({
      name: 'shop',
      content: 'data',
      format: 'json',
      mapping: { id: 'sku', name: 'name', text: ['category', 'description'], numeric: ['price_eur'], categorical: [] }
    });
    await userEvent.selectOptions(screen.getByLabelText('Role of column name'), 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Apply mapping' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose exactly one Name column.');
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
  });

  test('asks with a streamed answer: matches, the draft, then the checked answer citing the matches', async () => {
    const s = server({ 'GET /catalogues/c0123456789abcde': () => json(200, info()) });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt('/data?c=c0123456789abcde&q=tents%20under%20200');
    await waitFor(() => expect(s.fetchMock.mock.calls.some(([u]) => String(u).endsWith('/search/stream'))).toBe(true));
    const [url, init] = s.fetchMock.mock.calls.find(([u]) => String(u).endsWith('/search/stream'))!;
    expect(url).toBe('http://api.test/catalogues/c0123456789abcde/search/stream');
    expect(JSON.parse(init.body as string)).toEqual({ q: 'tents under 200', first: 10 });

    await s.send('hits', hits);
    const matches = await screen.findByRole('list', { name: 'Matches' });
    expect(
      within(matches)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['Tarnfell Hollow 1tent · price_eur 189', 'Lowmoss Meadow 3tent · price_eur 159']);
    expect(
      within(screen.getByRole('list', { name: 'Understood as:' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['category: tent', 'price_eur at most 200']);
    expect(screen.getByRole('status')).toHaveTextContent('2 matches for “tents under 200”. Writing the answer…');
    await s.send('delta', { text: 'Tarnfell Hollow 1 ' });
    expect(screen.getByRole('region', { name: 'Answer' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('region', { name: 'Answer' })).toHaveTextContent('Tarnfell Hollow 1');
    await s.send('final', {
      answer: {
        text: 'Tarnfell Hollow 1 costs 189.',
        cited: ['Tarnfell Hollow 1'],
        source: 'model',
        model: 'qwen3:1.7b'
      },
      answerStatus: 'ok'
    });
    const answer = screen.getByRole('region', { name: 'Answer' });
    expect(answer).not.toHaveAttribute('aria-busy');
    expect(answer).toHaveTextContent('Written by a local model (qwen3:1.7b) and checked against the catalogue.');
    expect(within(answer).getByRole('link', { name: 'Tarnfell Hollow 1' })).toHaveAttribute('href', '#match-TN-101');
    expect(screen.getByRole('status')).toHaveTextContent('2 matches for “tents under 200”. Answer ready.');
    // After a reload the file is not in the page: the mapping is read-only.
    expect(screen.queryByRole('button', { name: 'Apply mapping' })).not.toBeInTheDocument();
  });

  test('Stop aborts the answer, keeps the matches and moves focus to a note', async () => {
    const s = server({ 'GET /catalogues/c0123456789abcde': () => json(200, info()) });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt('/data?c=c0123456789abcde&q=tents');
    await waitFor(() => expect(s.fetchMock.mock.calls.some(([u]) => String(u).endsWith('/search/stream'))).toBe(true));
    await s.send('hits', hits);
    await s.send('delta', { text: 'Tarn' });
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    expect(s.aborted()).toBe(true);
    expect(screen.getByText('Answer stopped. The matches below are complete.')).toHaveFocus();
    expect(screen.getByRole('list', { name: 'Matches' })).toBeInTheDocument();
  });

  test('a catalogue the server no longer holds says to upload again', async () => {
    const s = server({ 'GET /catalogues/c0123456789abcde': () => json(404, { code: 'not_found', message: 'gone' }) });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt('/data?c=c0123456789abcde');
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer held by the server');
  });

  test('an empty question keeps focus in the field', async () => {
    const s = server({ 'POST /catalogues': () => json(201, info()) });
    vi.stubGlobal('fetch', s.fetchMock);
    renderAt();
    await userEvent.upload(screen.getByLabelText('CSV or JSON file'), new File(['x'], 'shop.csv'));
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    const field = await screen.findByRole('searchbox', { name: 'Question about outdoor-gear' });
    fireEvent.submit(field.closest('form')!);
    expect(field).toHaveFocus();
    expect(s.fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Your data without the API', () => {
  beforeEach(() => vi.resetModules());
  test('says what it needs', async () => {
    vi.doMock('../../config', () => ({ CATALOGUE_AVAILABLE: false, GRAPHQL_URL: '' }));
    const { default: Page } = await import('./CataloguePage');
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Your data needs the Pokédex service' })).toBeInTheDocument();
  });
});
