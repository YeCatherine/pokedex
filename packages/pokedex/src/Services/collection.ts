import { getIdFromURL } from './Common';

/** Where the collection lives, and the key the previous version used. */
export const COLLECTION_KEY = 'pokedex-collection';
export const LEGACY_KEY = 'capturedPokemonList';
/** Same-tab change notification; other tabs hear the `storage` event. */
const CHANGE_EVENT = 'pokedex-collection-change';

export interface CollectionEntry {
  name: string;
  id?: number;
  /** ISO time of capture; empty for captures moved over from the previous version. */
  capturedAt: string;
}

interface Stored {
  version: 1;
  entries: CollectionEntry[];
}

export interface CollectionSnapshot {
  entries: readonly CollectionEntry[];
  /** False once a write failed: captures then last only this visit. */
  persistent: boolean;
}

const NAME = /^[a-z0-9-]{1,64}$/;

/** Keeps well-formed entries, first occurrence of each name, in order. */
export const normalise = (raw: unknown): CollectionEntry[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: CollectionEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { name, id, url, capturedAt } = item as Record<string, unknown>;
    if (typeof name !== 'string' || !NAME.test(name) || seen.has(name)) continue;
    seen.add(name);
    const numericId =
      typeof id === 'number' && Number.isInteger(id) && id > 0
        ? id
        : typeof url === 'string'
          ? getIdFromURL(url)
          : undefined;
    entries.push({
      name,
      ...(typeof numericId === 'number' && !Number.isNaN(numericId) ? { id: numericId } : {}),
      capturedAt: typeof capturedAt === 'string' ? capturedAt : ''
    });
  }
  return entries;
};

const storage = (): Storage | undefined => {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined; // access itself can throw when storage is blocked
  }
};

/**
 * Reads the stored collection. A collection saved by the previous version
 * (an array of whole Pokémon under LEGACY_KEY) is moved over once.
 * Anything unreadable counts as empty rather than breaking the app.
 */
const readStored = (): CollectionEntry[] => {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(COLLECTION_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as Partial<Stored>;
      return normalise(parsed?.version === 1 ? parsed.entries : undefined);
    }
    const legacy = store.getItem(LEGACY_KEY);
    if (legacy !== null) {
      const entries = normalise(JSON.parse(legacy));
      if (write(entries)) store.removeItem(LEGACY_KEY);
      return entries;
    }
  } catch {
    // Unparseable JSON: treat as empty; the next capture overwrites it.
  }
  return [];
};

/** In-memory copy for when storage refuses writes. */
let memory: CollectionEntry[] | undefined;
let snapshot: CollectionSnapshot | undefined;

const write = (entries: CollectionEntry[]): boolean => {
  try {
    const store = storage();
    if (!store) throw new Error('no storage');
    const value: Stored = { version: 1, entries };
    store.setItem(COLLECTION_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

const changed = () => {
  snapshot = undefined;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGE_EVENT));
};

/** Current collection; the same object until something changes (for useSyncExternalStore). */
export const getCollection = (): CollectionSnapshot => {
  if (!snapshot) {
    snapshot = memory ? { entries: memory, persistent: false } : { entries: readStored(), persistent: true };
  }
  return snapshot;
};

/**
 * Applies a change to the freshest stored list (not a copy held in memory),
 * so a write never drops what another tab saved meanwhile, and re-normalises
 * so a name can never be stored twice.
 */
const update = (change: (entries: CollectionEntry[]) => CollectionEntry[]) => {
  const base = memory ?? readStored();
  const next = normalise(change([...base]));
  if (memory || !write(next)) {
    memory = next;
  }
  changed();
};

export const isCaptured = (name: string): boolean => getCollection().entries.some((entry) => entry.name === name);

/** Adds the creature once; adding one already there changes nothing. */
export const capture = (pokemon: { name: string; id?: number }, now: () => Date = () => new Date()) =>
  update((entries) =>
    entries.some((entry) => entry.name === pokemon.name)
      ? entries
      : [...entries, { name: pokemon.name, ...(pokemon.id ? { id: pokemon.id } : {}), capturedAt: now().toISOString() }]
  );

export const release = (name: string) => update((entries) => entries.filter((entry) => entry.name !== name));

export const toggleCapture = (pokemon: { name: string; id?: number }) =>
  isCaptured(pokemon.name) ? release(pokemon.name) : capture(pokemon);

/** Notifies on changes in this tab and in other tabs. */
export const subscribe = (listener: () => void): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === COLLECTION_KEY || event.key === LEGACY_KEY) {
      snapshot = undefined;
      listener();
    }
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
};

/** Test helper: forget cached state between tests. */
export const resetCollectionForTests = () => {
  memory = undefined;
  snapshot = undefined;
};
