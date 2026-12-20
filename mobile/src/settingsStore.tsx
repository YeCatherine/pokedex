import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useColorScheme } from "react-native";
import { localName, type NamesFile } from "./names";
import {
  DEFAULT_SETTINGS,
  matchLanguage,
  readSettings,
  resolveMode,
  type Language,
  type Settings,
  type Theme,
} from "./settings";

const KEY = "pokedex.native.settings.v1";

/**
 * The names data is bundled (assets/species-names.json, a copy of the web's
 * public/species-names.json) and parsed on first use, not at start-up.
 */
let names: NamesFile | null | undefined;
function namesFile(): NamesFile | null {
  if (names === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      names = require("../assets/species-names.json") as NamesFile;
    } catch {
      names = null;
    }
  }
  return names;
}

const deviceLanguage = (): Language => {
  try {
    return matchLanguage(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return "en";
  }
};

type SettingsApi = {
  settings: Settings;
  mode: "light" | "dark";
  setLanguage: (language: Language) => void;
  setTheme: (theme: Theme) => void;
  /** A creature's name in the chosen language. */
  nameOf: (creature: { id?: number | null; name: string }) => string;
};

const SettingsContext = createContext<SettingsApi | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const current = useRef(settings);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        const read = raw
          ? readSettings(raw)
          : { ...DEFAULT_SETTINGS, language: deviceLanguage() };
        current.current = read;
        setSettings(read);
      })
      .catch(() => undefined);
  }, []);

  const change = useCallback((patch: Partial<Settings>) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    setSettings(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const value = useMemo<SettingsApi>(
    () => ({
      settings,
      mode: resolveMode(settings.theme, system),
      setLanguage: (language) => change({ language }),
      setTheme: (theme) => change({ theme }),
      nameOf: (creature) =>
        localName(namesFile(), creature, settings.language),
    }),
    [settings, system, change],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsApi {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings outside SettingsProvider");
  return value;
}
