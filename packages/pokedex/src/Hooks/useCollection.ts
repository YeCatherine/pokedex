import { useSyncExternalStore } from 'react';
import { CollectionEntry, getCollection, isCaptured, subscribe, toggleCapture } from '../Services/collection';
import { saveCaptureForOffline } from '../offline/saveForOffline';

export interface UseCollection {
  entries: readonly CollectionEntry[];
  /** False when storage refuses writes; captures then last only this visit. */
  persistent: boolean;
  /** Storage holds data this version cannot read (e.g. from a newer version); it is kept untouched. */
  locked: boolean;
  isCaptured: (name: string) => boolean;
  toggle: (pokemon: { name: string; id?: number }) => void;
}

/** Captures or releases; a new capture is also saved for offline browsing. */
const toggle = (pokemon: { name: string; id?: number }) => {
  const capturing = !isCaptured(pokemon.name);
  toggleCapture(pokemon);
  if (capturing) void saveCaptureForOffline(pokemon);
};

/** The captured species, shared by every component and kept in sync across tabs. */
export default function useCollection(): UseCollection {
  const { entries, persistent, locked } = useSyncExternalStore(subscribe, getCollection, getCollection);
  return {
    entries,
    persistent,
    locked,
    isCaptured: (name) => entries.some((entry) => entry.name === name),
    toggle
  };
}
