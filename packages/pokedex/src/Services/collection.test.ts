import { vi } from 'vitest';
import {
  capture,
  COLLECTION_KEY,
  getCollection,
  isCaptured,
  LEGACY_KEY,
  normalise,
  release,
  resetCollectionForTests,
  subscribe,
  toggleCapture
} from './collection';

const stored = () => JSON.parse(localStorage.getItem(COLLECTION_KEY) || 'null');
const names = () => getCollection().entries.map((e) => e.name);
const at = (iso: string) => () => new Date(iso);

describe('collection store', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  test('captures small records in order and releases them', () => {
    capture({ name: 'fernlynx', id: 1 }, at('2026-01-02T03:04:05.000Z'));
    capture({ name: 'cloudseal', id: 27 });
    expect(stored()).toEqual({
      version: 1,
      entries: [
        { name: 'fernlynx', id: 1, capturedAt: '2026-01-02T03:04:05.000Z' },
        { name: 'cloudseal', id: 27, capturedAt: expect.any(String) }
      ]
    });
    release('fernlynx');
    expect(names()).toEqual(['cloudseal']);
    toggleCapture({ name: 'cloudseal' });
    toggleCapture({ name: 'ripplet', id: 7 });
    expect(names()).toEqual(['ripplet']);
    expect(isCaptured('ripplet')).toBe(true);
  });

  test('capturing twice keeps one entry, with its first capture time', () => {
    capture({ name: 'fernlynx', id: 1 }, at('2026-01-01T00:00:00.000Z'));
    capture({ name: 'fernlynx', id: 1 }, at('2026-02-01T00:00:00.000Z'));
    expect(stored().entries).toEqual([{ name: 'fernlynx', id: 1, capturedAt: '2026-01-01T00:00:00.000Z' }]);
  });

  test('a write keeps what another tab saved since this tab last read', () => {
    capture({ name: 'fernlynx', id: 1 });
    expect(names()).toEqual(['fernlynx']); // this tab's cached view
    // Another tab writes; this tab misses the storage event.
    localStorage.setItem(
      COLLECTION_KEY,
      JSON.stringify({ version: 1, entries: [...stored().entries, { name: 'cloudseal', id: 27, capturedAt: '' }] })
    );
    capture({ name: 'ripplet', id: 7 });
    expect(stored().entries.map((e: { name: string }) => e.name)).toEqual(['fernlynx', 'cloudseal', 'ripplet']);
  });

  test('moves a collection from the previous version over once, without duplicates or junk', () => {
    localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify([
        { name: 'fernlynx', url: '/api/v2/pokemon-species/1/', stats: [{}] },
        { id: 27, name: 'cloudseal' },
        { name: 'fernlynx' },
        { name: 'Bad Name' },
        null,
        'thornlynx'
      ])
    );
    expect(getCollection().entries).toEqual([
      { name: 'fernlynx', id: 1, capturedAt: '' },
      { name: 'cloudseal', id: 27, capturedAt: '' }
    ]);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(stored().entries).toHaveLength(2);
  });

  test('reads stored duplicates and malformed entries as one clean list', () => {
    localStorage.setItem(
      COLLECTION_KEY,
      JSON.stringify({ version: 1, entries: [{ name: 'a' }, { name: 'a', id: 3 }, { name: 'b', id: -1 }, { id: 4 }] })
    );
    expect(getCollection().entries).toEqual([
      { name: 'a', capturedAt: '' },
      { name: 'b', capturedAt: '' }
    ]);
  });

  test.each([
    ['a newer version', JSON.stringify({ version: 2, entries: [{ name: 'x', capturedAt: '' }] })],
    ['unparseable JSON', '{not json'],
    ['not an object', '"x"']
  ])('never overwrites data it cannot read (%s): captures stay in memory', (_, raw) => {
    localStorage.setItem(COLLECTION_KEY, raw);
    expect(getCollection()).toEqual({ entries: [], persistent: false, locked: true });
    capture({ name: 'fernlynx', id: 1 });
    capture({ name: 'cloudseal', id: 27 });
    release('cloudseal');
    expect(localStorage.getItem(COLLECTION_KEY)).toBe(raw);
    expect(getCollection()).toEqual({
      entries: [expect.objectContaining({ name: 'fernlynx' })],
      persistent: false,
      locked: true
    });
  });

  test('a rollback keeps the newer collection for when the newer version returns', () => {
    const newer = JSON.stringify({ version: 2, entries: [{ name: 'x', capturedAt: '' }], tags: ['favourites'] });
    localStorage.setItem(COLLECTION_KEY, newer);
    capture({ name: 'fernlynx', id: 1 });
    resetCollectionForTests(); // a reload of the old build
    expect(localStorage.getItem(COLLECTION_KEY)).toBe(newer);
    expect(names()).toEqual([]);
  });

  test('keeps captures in memory and says so when storage refuses writes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    capture({ name: 'fernlynx', id: 1 });
    capture({ name: 'cloudseal', id: 27 });
    capture({ name: 'fernlynx', id: 1 });
    expect(getCollection()).toEqual({
      entries: [expect.objectContaining({ name: 'fernlynx' }), expect.objectContaining({ name: 'cloudseal' })],
      persistent: false,
      locked: false
    });
    expect(localStorage.getItem(COLLECTION_KEY)).toBeNull();
  });

  test('notifies subscribers of changes here and in other tabs', () => {
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);
    capture({ name: 'fernlynx', id: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    localStorage.setItem(COLLECTION_KEY, JSON.stringify({ version: 1, entries: [] }));
    window.dispatchEvent(new StorageEvent('storage', { key: COLLECTION_KEY }));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(names()).toEqual([]);
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    capture({ name: 'cloudseal' });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  test('normalise keeps the first of each name and only valid ids', () => {
    expect(
      normalise([
        { name: 'a', id: 2.5 },
        { name: 'a', id: 1 }
      ])
    ).toEqual([{ name: 'a', capturedAt: '' }]);
    expect(normalise('nope')).toEqual([]);
  });
});
