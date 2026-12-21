import type { AskAnswer, AskFilter, FilterChip } from '@pokedex/core';
import { EN, type MessageKey, type Translator } from '../../i18n';

type T = Translator['t'];

/** A key when the dictionary has one, else the value as it came (a type or stat the app does not know). */
const known = (t: T, key: string, fallback: string): string => {
  const text = t(key as MessageKey);
  return text === undefined || text === key ? fallback : text;
};

/**
 * Names of types and stats inside Ask's sentences. English keeps the words
 * the question parser reads ("type: water", "highest attack first"); other
 * languages get their own names ("Typ: Wasser").
 */
export interface ValueNames {
  type: (type: string) => string;
  stat: (stat: string) => string;
}

export const valueNames = (t: T = EN.t, language = 'en'): ValueNames =>
  language === 'en'
    ? { type: (type) => type, stat: (stat) => stat }
    : { type: (type) => known(t, `type.${type}`, type), stat: (stat) => known(t, `stat.${stat}`, stat) };

/** Who wrote the answer, so a reader knows how far to trust it (Ask and Your data). */
export const provenance = (answer: Pick<AskAnswer, 'source' | 'model'>, status: string, t: T = EN.t): string => {
  if (answer.source === 'model') return t('answer.byModel', { model: answer.model ?? t('answer.unknownModel') });
  return t(status === 'ok' ? 'answer.fromFacts' : 'answer.fromFactsReplaced');
};

/**
 * The understood filter as chips, as @pokedex/core's filterChips builds
 * them (same order, same edits), with the labels in the chosen language.
 * Moves, abilities and species names are PokeAPI names and stay as they are.
 */
export function askChips(f: AskFilter, t: T = EN.t, names: ValueNames = valueNames(t)): FilterChip[] {
  const typeName = names.type;
  const statName = names.stat;
  const out: FilterChip[] = [];
  if (f.types.length)
    out.push({
      label: t('ask.chip.type', { types: f.types.map(typeName).join(t('ask.chip.and')) }),
      remove: { types: [] }
    });
  for (const s of f.minStats)
    out.push({
      label: t('ask.chip.minStat', { stat: statName(s.name), value: s.value }),
      remove: { minStats: f.minStats.filter((other) => other.name !== s.name) }
    });
  if (f.sortBy) out.push({ label: t('ask.chip.sort', { stat: statName(f.sortBy) }), remove: { sortBy: null } });
  if (f.move) out.push({ label: t('ask.chip.knows', { move: f.move }) });
  if (f.ability) out.push({ label: t('ask.chip.ability', { ability: f.ability }) });
  if (f.evolvesFrom) out.push({ label: t('ask.chip.from', { name: f.evolvesFrom }) });
  if (f.evolvesInto) out.push({ label: t('ask.chip.into', { name: f.evolvesInto }) });
  if (f.evolvesWithItem) out.push({ label: t('ask.chip.item'), remove: { evolvesWithItem: false } });
  if (f.names.length) out.push({ label: t('ask.chip.named', { names: f.names.join(t('answer.list')) }) });
  return out;
}
