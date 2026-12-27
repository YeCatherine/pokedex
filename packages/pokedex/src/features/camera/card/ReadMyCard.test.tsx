import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { CardMatch } from '@pokedex/core';
import ReadMyCard from './ReadMyCard';
import type useCardReader from './useCardReader';
import { CAMERA_MESSAGES } from '../messages';
import { I18nProvider } from '../../../i18n';

vi.mock('../../describe/useVisualIndex', () => ({
  loadVisualIndex: async () => ({
    version: 1,
    source: 'test',
    entries: [
      { id: 25, name: 'pikachu' },
      { id: 26, name: 'raichu' }
    ]
  })
}));

type Reader = ReturnType<typeof useCardReader>;
const reader = (over: Partial<Reader> = {}): Reader => ({
  state: { status: 'off' },
  install: vi.fn(),
  remove: vi.fn(async () => undefined),
  read: vi.fn(),
  ...over
});
const reads = (match: CardMatch) =>
  vi.fn(async () => ({
    match,
    lines: [{ text: 'Pikachu', confidence: 0.9, box: { x: 0, y: 0, w: 1, h: 0.05 } }],
    ms: 80
  }));
const candidate = (speciesId: number, name: string, score = 0.9) => ({ speciesId, name, locale: 'en', score });

const show = (r: Reader, useReader = vi.fn(() => r)) => {
  render(
    <I18nProvider>
      <MemoryRouter>
        <ReadMyCard useReader={useReader} />
      </MemoryRouter>
    </I18nProvider>
  );
  return useReader;
};
const photo = () => new File([new Uint8Array([1])], 'card.jpg', { type: 'image/jpeg' });
const pick = () => userEvent.upload(screen.getByLabelText('Take or choose a photo'), photo());

beforeEach(() => {
  window.localStorage.clear();
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
});

test('offers the download with its size and language, and starts it only on request', async () => {
  const r = reader();
  show(r);
  expect(screen.getByText(/Tesseract text reader, about 7 MB .*text for English/)).toBeInTheDocument();
  expect(screen.getByLabelText('Take or choose a photo')).toBeDisabled();
  expect(r.install).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Download text reader (7 MB)' }));
  expect(r.install).toHaveBeenCalled();
});

test('the language on the card starts as the app language and can be changed', async () => {
  window.localStorage.setItem('pokedex.language', 'de');
  const useReader = show(reader());
  expect(useReader).toHaveBeenLastCalledWith('de');
  await userEvent.selectOptions(screen.getByLabelText(CAMERA_MESSAGES.de['card.language']), 'ja');
  expect(useReader).toHaveBeenLastCalledWith('ja');
});

test('a clear read names the creature and links to it', async () => {
  const read = reads({ status: 'match', candidates: [candidate(25, 'Pikachu'), candidate(26, 'Raichu', 0.6)] });
  show(reader({ state: { status: 'ready' }, read }));
  await pick();
  expect(await screen.findByText('This card shows Pikachu.')).toBeInTheDocument();
  const list = await screen.findByRole('list', { name: 'Creatures the card may show' });
  // Sure of it: one creature, not a choice.
  await waitFor(() => expect(list.querySelectorAll('a')).toHaveLength(1));
  expect(list.querySelector('a')).toHaveTextContent('pikachu');
});

test('a weak read says "not sure" and offers the candidates instead of naming one', async () => {
  const read = reads({ status: 'unsure', candidates: [candidate(26, 'Raichu', 0.7), candidate(25, 'Pikachu', 0.68)] });
  show(reader({ state: { status: 'ready' }, read }));
  await pick();
  expect(await screen.findByText('Not sure. Is it one of these?')).toBeInTheDocument();
  expect(screen.queryByText(/This card shows/)).not.toBeInTheDocument();
  const list = await screen.findByRole('list', { name: 'Creatures the card may show' });
  await waitFor(() => expect(list.querySelectorAll('a')).toHaveLength(2));
});

test('no name found gives advice and no creatures', async () => {
  show(reader({ state: { status: 'ready' }, read: reads({ status: 'none', candidates: [] }) }));
  await pick();
  expect(await screen.findByText(/No creature name found/)).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Creatures the card may show' })).not.toBeInTheDocument();
});

test('a picture that cannot be opened says so', async () => {
  const read = vi.fn(async () => {
    throw new Error('bad image');
  });
  show(reader({ state: { status: 'ready' }, read }));
  await pick();
  expect(await screen.findByText('That image could not be read. Try another photo.')).toBeInTheDocument();
});

test('a load error shows the reason and lets the person try again', async () => {
  const r = reader({ state: { status: 'error', message: 'HTTP 503' } });
  show(r);
  expect(screen.getByRole('alert')).toHaveTextContent('The text reader could not start: HTTP 503');
  await userEvent.click(screen.getByRole('button', { name: 'Download text reader (7 MB)' }));
  expect(r.install).toHaveBeenCalled();
});

test('a ready reader can be removed', async () => {
  const r = reader({ state: { status: 'ready' } });
  show(r);
  await userEvent.click(screen.getByRole('button', { name: 'Remove text reader' }));
  expect(r.remove).toHaveBeenCalled();
});
