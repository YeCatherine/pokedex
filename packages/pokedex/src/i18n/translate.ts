import { en } from './messages/en';
import { de } from './messages/de';
import { fr } from './messages/fr';
import { es } from './messages/es';
import { it } from './messages/it';
import { ja } from './messages/ja';
import { ko } from './messages/ko';
import { zhHans } from './messages/zh-Hans';
import type { Language } from './languages';

export type MessageKey = keyof typeof en;
/** A full dictionary: every English key, nothing else. */
export type Messages = { readonly [K in MessageKey]: string };
/** Keys with plural forms, without the ".one" / ".other" ending. */
export type PluralKey = MessageKey extends infer K ? (K extends `${infer Base}.other` ? Base : never) : never;
export type Params = Record<string, string | number>;

export const DICTIONARIES: Record<Language, Messages> = { en, de, fr, es, it, ja, ko, 'zh-Hans': zhHans };

export interface Translator {
  /** The text for a key, with {placeholders} filled in; English when the dictionary lacks it. */
  t: (key: MessageKey, params?: Params) => string;
  /** The plural form for count (Intl.PluralRules), with {count} formatted for the language. */
  plural: (key: PluralKey, count: number, params?: Params) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  /** "0.4 m", "5,1 kg": a value with a short unit, at most one decimal. */
  formatUnit: (value: number, unit: 'meter' | 'kilometer' | 'kilogram') => string;
}

/** The parts of a Translator that code outside components takes (formatting, model text). */
export type Wording = Pick<Translator, 't' | 'plural' | 'formatNumber' | 'formatUnit'>;

const fill = (template: string, params: Params | undefined, format: (n: number) => string): string =>
  params
    ? template.replace(/\{(\w+)\}/g, (match, name: string) => {
        const value = params[name];
        if (value === undefined) return match;
        return typeof value === 'number' ? format(value) : value;
      })
    : template;

export const createTranslator = (language: Language, dictionary: Partial<Messages>): Translator => {
  const numbers = new Intl.NumberFormat(language);
  const rules = new Intl.PluralRules(language);
  const formatNumber = (value: number, options?: Intl.NumberFormatOptions) =>
    options ? new Intl.NumberFormat(language, options).format(value) : numbers.format(value);
  const t = (key: MessageKey, params?: Params) => fill(dictionary[key] ?? en[key], params, formatNumber);
  return {
    t,
    formatNumber,
    plural: (key, count, params) => {
      const exact = `${key}.${rules.select(count)}` as MessageKey;
      const chosen = exact in en ? exact : (`${key}.other` as MessageKey);
      return t(chosen, { ...params, count });
    },
    formatUnit: (value, unit) =>
      formatNumber(value, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 })
  };
};

/**
 * English, for code that runs without a provider (and the default of helpers
 * that take a Wording, so their English callers and tests read as before).
 */
export const EN: Translator = createTranslator('en', en);
