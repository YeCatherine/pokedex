/**
 * The app's languages. Use useI18n() (or useT()) in components:
 *
 *   const { t, plural, nameOf, language } = useI18n();
 *   t('spotlight.viewDetails')                 // "View details" / "Details ansehen"
 *   t('capture.capture', { name })             // fills {name}
 *   plural('collection.count', n)              // Intl.PluralRules, {count} formatted
 *   nameOf(pokemon.name, id)                   // creature name in the chosen language
 *
 * Add a string by adding its key to messages/en.ts; the type check then asks
 * for it in every other language.
 */
import { en } from './messages/en';
import type { MessageKey } from './translate';

export { I18nProvider, useI18n, useT } from './I18nProvider';
export type { I18n } from './I18nProvider';
export { LANGUAGES, NATIVE_NAMES, DEFAULT_LANGUAGE, isLanguage } from './languages';
export type { Language } from './languages';
export type { MessageKey, PluralKey, Params, Translator, Wording } from './translate';
export { EN } from './translate';
export { rich } from './rich';

/** Section keys for the navigation (NavItems): translate with t(navLabel('explore')). */
export type NavKey = 'explore' | 'ask' | 'describe' | 'nearby' | 'collection' | 'compare' | 'camera' | 'data' | 'ops';
export const navLabel = (key: NavKey): MessageKey => `nav.${key}`;

/** The English label for a section, for code that has no translator. */
export const navLabelEn = (key: NavKey): string => en[navLabel(key)];
