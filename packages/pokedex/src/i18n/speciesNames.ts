import type { Language } from './languages';

/**
 * Creature names in every UI language (public/species-names.json, made by
 * scripts/speciesNames.cjs). Fetched only when a language other than
 * English is chosen, so it never weighs on the main bundle; the service
 * worker precaches it with the other build files, so it works offline.
 */
export interface SpeciesNames {
  version: 1;
  languages: string[];
  /** Species number -> names in the order of `languages`. */
  names: Record<string, string[]>;
}

/** A build can point elsewhere (REACT_APP_SPECIES_NAMES_URL); the default ships with the app. */
export const SPECIES_NAMES_URL: string =
  import.meta.env.REACT_APP_SPECIES_NAMES_URL || `${import.meta.env.BASE_URL}species-names.json`;

let cached: Promise<SpeciesNames> | undefined;

/** Fetches the table once per page load; a failed fetch is forgotten so the next call retries. */
export const loadSpeciesNames = (): Promise<SpeciesNames> => {
  cached ??= fetch(SPECIES_NAMES_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`species names: ${res.status}`);
      return res.json() as Promise<SpeciesNames>;
    })
    .then((table) => {
      if (table?.version !== 1 || !Array.isArray(table.languages) || typeof table.names !== 'object') {
        throw new Error('species names: unknown format');
      }
      return table;
    })
    .catch((error) => {
      cached = undefined;
      throw error;
    });
  return cached;
};

/** Test hook: forget the cached table. */
export const resetSpeciesNames = () => {
  cached = undefined;
};

/** The name of species `id` in `language`, if the table has one. */
export const nameIn = (table: SpeciesNames | undefined, id: number | undefined, language: Language) => {
  if (!table || typeof id !== 'number') return undefined;
  const column = table.languages.indexOf(language);
  return column < 0 ? undefined : table.names[String(id)]?.[column] || undefined;
};
