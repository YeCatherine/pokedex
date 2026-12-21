/**
 * The UI languages. Each has creature names in PokeAPI, so the whole page,
 * names included, can follow the choice. Keep in step with LANGUAGES in
 * scripts/speciesNames.cjs (the order of each row in species-names.json).
 */
export const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans'] as const;
export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = 'en';

/** What the switcher shows: each language in its own words. */
export const NATIVE_NAMES: Record<Language, string> = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  'zh-Hans': '简体中文'
};

export const STORAGE_KEY = 'pokedex.language';

export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);

/**
 * A browser language tag ("de-AT", "zh-CN") to a supported language.
 * Chinese maps to Simplified unless the tag says Traditional (Hant, TW, HK, MO),
 * which is not offered.
 */
export const matchLanguage = (tag: string): Language | undefined => {
  const parts = tag.trim().toLowerCase().split(/[-_]/);
  const [primary] = parts;
  if (!primary) return undefined;
  if (primary === 'zh') {
    const traditional = parts.some((p) => p === 'hant' || p === 'tw' || p === 'hk' || p === 'mo');
    return traditional ? undefined : 'zh-Hans';
  }
  return LANGUAGES.find((lang) => lang === primary);
};

/** The saved choice if it is supported, else the first supported browser language, else English. */
export const detectLanguage = (saved: string | null | undefined, preferred: readonly string[]): Language => {
  if (isLanguage(saved)) return saved;
  for (const tag of preferred) {
    const match = matchLanguage(tag);
    if (match) return match;
  }
  return DEFAULT_LANGUAGE;
};

const defaultStorage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage);

/** The saved choice, or null when there is none or storage is unavailable. */
export const readSavedLanguage = (storage: Storage | undefined = defaultStorage()): string | null => {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
};

/** Best effort: a private window or a full quota only loses the memory of the choice. */
export const saveLanguage = (language: Language, storage: Storage | undefined = defaultStorage()): void => {
  try {
    storage?.setItem(STORAGE_KEY, language);
  } catch {
    // Not saved; the choice still applies to this page.
  }
};

/** The browser's preferred languages, most preferred first. */
export const browserLanguages = (): readonly string[] => {
  if (typeof navigator === 'undefined') return [];
  if (navigator.languages?.length) return navigator.languages;
  return navigator.language ? [navigator.language] : [];
};
