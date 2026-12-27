import type { Language } from '../../../i18n';

/** Tesseract's name for the text data of each app language, and its download size in MB (gzip). */
export const CARD_LANGUAGES: Record<Language, { code: string; mb: number }> = {
  en: { code: 'eng', mb: 2.95 },
  de: { code: 'deu', mb: 1.33 },
  fr: { code: 'fra', mb: 0.71 },
  es: { code: 'spa', mb: 2.1 },
  it: { code: 'ita', mb: 1.66 },
  ja: { code: 'jpn', mb: 2.03 },
  ko: { code: 'kor', mb: 1.57 },
  'zh-Hans': { code: 'chi_sim', mb: 1.72 }
};

/** The reader itself: Tesseract's WebAssembly core and worker script, in MB. */
const ENGINE_MB = 4;

/** The whole first download for a language, shown before the person opts in. */
export const readerSizeMb = (language: Language) => Math.round(ENGINE_MB + CARD_LANGUAGES[language].mb);
