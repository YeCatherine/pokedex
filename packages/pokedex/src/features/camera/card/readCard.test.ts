import type { OcrLine } from '@pokedex/core';
import { readCard } from './readCard';

const line = (text: string, confidence = 0.95): OcrLine => ({
  text,
  confidence,
  box: { x: 0.1, y: 0.05, w: 0.4, h: 0.05 }
});
/** An engine whose two looks at the photo return the given lines. */
const looks = (whole: OcrLine[], top: OcrLine[] = []) =>
  vi.fn(async (_photo: Blob, look: 'whole' | 'top') => (look === 'whole' ? whole : top));
const photo = new Blob();

test('one look is enough when the name is clear', async () => {
  const read = looks([line('Pikachu')]);
  const { match, lines } = await readCard(read, photo, 'en');
  expect(match).toMatchObject({
    status: 'match',
    candidates: expect.arrayContaining([expect.objectContaining({ speciesId: 25 })])
  });
  expect(match.candidates[0].speciesId).toBe(25);
  expect(lines).toEqual([line('Pikachu')]);
  expect(read.mock.calls.map(([, look]) => look)).toEqual(['whole']);
});

test('looks again at the top of the card when the first look is not sure', async () => {
  const read = looks([line('Pkachx')], [line('Pikachu')]);
  expect((await readCard(read, photo, 'en')).match).toMatchObject({
    status: 'match',
    candidates: expect.arrayContaining([expect.objectContaining({ speciesId: 25 })])
  });
  expect(read.mock.calls.map(([, look]) => look)).toEqual(['whole', 'top']);
});

test('two unsure looks stay unsure, with the better read shown', async () => {
  const better = looks([line('Pikxxhu')], [line('Pixxxhu')]);
  const first = await readCard(better, photo, 'en');
  expect(first.match.status).toBe('unsure');
  expect(first.lines[0].text).toBe('Pikxxhu');
});

test('an empty second look does not lose the first one', async () => {
  const { match } = await readCard(looks([line('Pikxxhu')], []), photo, 'en');
  expect(match.status).toBe('unsure');
  expect(match.candidates.map((c) => c.speciesId)).toContain(25);
});

test('names the creature in the language of the card', async () => {
  const { match } = await readCard(looks([line('ピカチュウ')]), photo, 'ja');
  expect(match.candidates[0]).toMatchObject({ speciesId: 25, name: 'ピカチュウ', locale: 'ja' });
});
