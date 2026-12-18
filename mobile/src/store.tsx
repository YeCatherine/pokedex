import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { loadDetail } from "./api";
import type { Detail } from "./api";
import { EMPTY, readStoredValue, toggleCaught, toggleCompare } from "./model";
import type { Saved } from "./model";

const KEY = "pokedex.native.v1";

type Store = {
  saved: Saved;
  ready: boolean;
  /** False when the device refused to store: changes last until the app closes. */
  persistent: boolean;
  /** The device holds data this version cannot read (e.g. a newer version's); it is kept untouched. */
  locked: boolean;
  update: (change: (s: Saved) => Saved) => void;
  catchToggle: (p: { name: string; id?: number }) => void;
  compareToggle: (name: string) => boolean;
  remember: (d: Detail) => void;
};

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>(EMPTY);
  const [ready, setReady] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const [locked, setLocked] = useState(false);
  const current = useRef(saved);
  // Until the stored value has been read (or if it cannot be), never write.
  const writable = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        const read = readStoredValue(raw);
        current.current = read.saved;
        setSaved(read.saved);
        writable.current = !read.locked;
        if (read.locked) {
          setLocked(true);
          setPersistent(false);
        }
      })
      // Could not read what is there: do not write over it either.
      .catch(() => setPersistent(false))
      .finally(() => setReady(true));
  }, []);

  const update = useCallback((change: (s: Saved) => Saved) => {
    const next = change(current.current);
    if (next === current.current) return;
    current.current = next;
    setSaved(next);
    if (!writable.current) return;
    AsyncStorage.setItem(KEY, JSON.stringify(next)).then(
      () => setPersistent(true),
      () => setPersistent(false)
    );
  }, []);

  const remember = useCallback(
    (d: Detail) =>
      update((s) => ({ ...s, details: { ...s.details, [d.name]: d } })),
    [update]
  );

  const catchToggle = useCallback(
    (p: { name: string; id?: number }) => {
      update((s) => toggleCaught(s, p));
      // Keep the caught creature's details for offline use.
      if (!current.current.details[p.name]) {
        loadDetail(p.name)
          .then((d) => d && remember(d))
          .catch(() => undefined);
      }
    },
    [update, remember]
  );

  const compareToggle = useCallback(
    (name: string) => {
      const result = toggleCompare(current.current, name);
      update(() => result.saved);
      return !result.refused;
    },
    [update]
  );

  return (
    <StoreContext.Provider
      value={{
        saved,
        ready,
        persistent,
        locked,
        update,
        catchToggle,
        compareToggle,
        remember,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error("useStore outside StoreProvider");
  return value;
}
