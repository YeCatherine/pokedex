/**
 * App settings kept on the device: the language creature names are shown
 * in, and the theme. Platform-free so the rules are unit tested; the
 * provider in settingsStore.tsx reads and writes them.
 */

/** The languages of the shared names data (packages/pokedex/public/species-names.json). */
export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "de", label: "Deutsch" },
  { code: "fr", label: "Français" },
  { code: "es", label: "Español" },
  { code: "it", label: "Italiano" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "zh-Hans", label: "简体中文" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];
export type Theme = "system" | "light" | "dark";
export const THEMES: { code: Theme; label: string }[] = [
  { code: "system", label: "System" },
  { code: "light", label: "Light" },
  { code: "dark", label: "Dark" },
];

export type Settings = { version: 1; language: Language; theme: Theme };

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  language: "en",
  theme: "system",
};

const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.some((l) => l.code === value);
const isTheme = (value: unknown): value is Theme =>
  THEMES.some((t) => t.code === value);

/** A stored value; any part that cannot be used falls back to its default. */
export function readSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return DEFAULT_SETTINGS;
    const { language, theme } = parsed as Partial<Settings>;
    return {
      version: 1,
      language: isLanguage(language) ? language : DEFAULT_SETTINGS.language,
      theme: isTheme(theme) ? theme : DEFAULT_SETTINGS.theme,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** The mode Forma paints: the chosen theme, or the device's when "System". */
export const resolveMode = (
  theme: Theme,
  system: "light" | "dark" | null | undefined,
): "light" | "dark" =>
  theme === "system" ? (system === "dark" ? "dark" : "light") : theme;

/** The closest supported language for a BCP 47 tag; English otherwise. */
export function matchLanguage(tag: string | undefined): Language {
  if (!tag) return "en";
  const lower = tag.toLowerCase();
  if (lower.startsWith("zh")) return "zh-Hans";
  const base = lower.split("-")[0];
  return isLanguage(base) ? base : "en";
}
