import { titleCase } from "./titleCase";
import type { Language } from "./settings";

/**
 * Creature names in eight languages, keyed by species id, in the order of
 * `languages` (the web app generates packages/pokedex/public/species-names.json
 * from PokeAPI; the app bundles a copy in assets/ so it works offline).
 */
export type NamesFile = {
  version: 1;
  source: string;
  languages: string[];
  names: Record<string, string[]>;
};

/** "Mr. Mime" -> "mr-mime", "Nidoran♀" -> "nidoran-f": the catalogue's slug. */
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/♀/g, "-f")
    .replace(/♂/g, "-m")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.'’:]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * A creature's name in `language`. The names data belongs to PokeAPI's
 * ids, so it is used only when its English name is this creature's: the
 * offline fixtures reuse ids for invented creatures, which keep their own
 * names.
 */
export function localName(
  file: NamesFile | null,
  creature: { id?: number | null; name: string },
  language: Language,
): string {
  const fallback = titleCase(creature.name);
  if (!file || creature.id == null) return fallback;
  const row = file.names[String(creature.id)];
  if (!row?.[0]) return fallback;
  const english = slug(row[0]);
  const same =
    creature.name === english || creature.name.startsWith(`${english}-`);
  if (!same) return fallback;
  const index = file.languages.indexOf(language);
  return (index >= 0 ? row[index] : undefined) || row[0];
}
