import { useSyncExternalStore } from 'react';
import { CollectionEntry, getCollection, subscribe, toggleCapture } from '../Services/collection';

export interface UseCollection {
  entries: readonly CollectionEntry[];
  /** False when storage refuses writes; captures then last only this visit. */
  persistent: boolean;
  isCaptured: (name: string) => boolean;
  toggle: (pokemon: { name: string; id?: number }) => void;
}

/** The captured species, shared by every component and kept in sync across tabs. */
export default function useCollection(): UseCollection {
  const { entries, persistent } = useSyncExternalStore(subscribe, getCollection, getCollection);
  return {
    entries,
    persistent,
    isCaptured: (name) => entries.some((entry) => entry.name === name),
    toggle: toggleCapture
  };
}
