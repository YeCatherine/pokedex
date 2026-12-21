import { vi } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  detectLanguage,
  LANGUAGES,
  matchLanguage,
  NATIVE_NAMES,
  readSavedLanguage,
  saveLanguage,
  STORAGE_KEY
} from './languages';
import { createTranslator, DICTIONARIES } from './translate';
import { en } from './messages/en';
import { loadSpeciesNames, nameIn, resetSpeciesNames } from './speciesNames';

describe('supported languages', () => {
  test('are the eight UI languages, each with its native name', () => {
    expect(LANGUAGES).toEqual(['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans']);
    expect(LANGUAGES.map((l) => NATIVE_NAMES[l])).toEqual([
      'English',
      'Deutsch',
      'Français',
      'Español',
      'Italiano',
      '日本語',
      '한국어',
      '简体中文'
    ]);
  });

  test('every dictionary has exactly the English keys', () => {
    for (const lang of LANGUAGES) {
      expect(Object.keys(DICTIONARIES[lang]).sort()).toEqual(Object.keys(en).sort());
    }
  });
});

describe('language detection', () => {
  test('matches browser tags to a supported language', () => {
    expect(matchLanguage('de-AT')).toBe('de');
    expect(matchLanguage('FR')).toBe('fr');
    expect(matchLanguage('zh-CN')).toBe('zh-Hans');
    expect(matchLanguage('zh-Hans-SG')).toBe('zh-Hans');
    expect(matchLanguage('zh')).toBe('zh-Hans');
    expect(matchLanguage('ja-JP')).toBe('ja');
    // Traditional Chinese is not offered: no guess.
    expect(matchLanguage('zh-TW')).toBeUndefined();
    expect(matchLanguage('zh-Hant-HK')).toBeUndefined();
    expect(matchLanguage('pt-BR')).toBeUndefined();
    expect(matchLanguage('')).toBeUndefined();
  });

  test('a saved choice wins over the browser', () => {
    expect(detectLanguage('ko', ['de-DE', 'en'])).toBe('ko');
  });

  test('without a saved choice, the first supported browser language wins', () => {
    expect(detectLanguage(null, ['pt-BR', 'it-IT', 'de'])).toBe('it');
  });

  test('falls back to English for unknown saved values and unsupported browsers', () => {
    expect(detectLanguage('klingon', ['pt-BR'])).toBe(DEFAULT_LANGUAGE);
    expect(detectLanguage(undefined, [])).toBe('en');
  });
});

describe('persistence', () => {
  beforeEach(() => window.localStorage.clear());

  test('saves and reads the choice', () => {
    expect(readSavedLanguage()).toBeNull();
    saveLanguage('fr');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('fr');
    expect(readSavedLanguage()).toBe('fr');
  });

  test('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      }
    } as unknown as Storage;
    expect(readSavedLanguage(broken)).toBeNull();
    expect(() => saveLanguage('de', broken)).not.toThrow();
  });
});

describe('translator', () => {
  test('translates and fills in parameters', () => {
    const { t } = createTranslator('de', DICTIONARIES.de);
    expect(t('spotlight.viewDetails')).toBe('Details ansehen');
    expect(t('capture.capture', { name: 'Pikachu' })).toBe('Pikachu fangen');
  });

  test('falls back to English for a key a dictionary lacks', () => {
    const partial: Partial<Record<keyof typeof en, string>> = Object.fromEntries(
      Object.entries(DICTIONARIES.de).filter(([key]) => key !== 'spotlight.showAnother')
    );
    const { t } = createTranslator('de', partial);
    expect(t('spotlight.showAnother')).toBe(en['spotlight.showAnother']);
    expect(t('spotlight.viewDetails')).toBe('Details ansehen');
  });

  test('picks plural forms with the language rules', () => {
    expect(createTranslator('en', DICTIONARIES.en).plural('collection.count', 1)).toBe('1 species');
    expect(createTranslator('en', DICTIONARIES.en).plural('collection.count', 3)).toBe('3 species');
    expect(createTranslator('de', DICTIONARIES.de).plural('collection.count', 1)).toBe('1 Art');
    expect(createTranslator('de', DICTIONARIES.de).plural('collection.count', 2)).toBe('2 Arten');
    // Japanese has a single form ("other").
    expect(createTranslator('ja', DICTIONARIES.ja).plural('collection.count', 1)).toBe('1種');
  });

  test('formats units in the language', () => {
    expect(createTranslator('en', DICTIONARIES.en).formatUnit(0.4, 'meter')).toBe('0.4 m');
    expect(createTranslator('en', DICTIONARIES.en).formatUnit(5.1, 'kilogram')).toBe('5.1 kg');
    expect(createTranslator('de', DICTIONARIES.de).formatUnit(0.4, 'meter')).toBe('0,4 m');
  });
});

describe('creature names', () => {
  const table = {
    version: 1 as const,
    languages: ['en', 'de', 'fr', 'es', 'it', 'ja', 'ko', 'zh-Hans'],
    names: { '25': ['Pikachu', 'Pikachu', 'Pikachu', 'Pikachu', 'Pikachu', 'ピカチュウ', '피카츄', '皮卡丘'] }
  };

  afterEach(() => {
    resetSpeciesNames();
    vi.unstubAllGlobals();
  });

  test('looks a name up by species number and language', () => {
    expect(nameIn(table, 25, 'ja')).toBe('ピカチュウ');
    expect(nameIn(table, 25, 'zh-Hans')).toBe('皮卡丘');
    expect(nameIn(table, 26, 'ja')).toBeUndefined();
    expect(nameIn(table, undefined, 'ja')).toBeUndefined();
    expect(nameIn(undefined, 25, 'ja')).toBeUndefined();
  });

  test('loads the table once and rejects an unknown format', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => table });
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadSpeciesNames()).resolves.toEqual(table);
    await loadSpeciesNames();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/species-names\.json$/);

    resetSpeciesNames();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ version: 2 }) }));
    await expect(loadSpeciesNames()).rejects.toThrow(/unknown format/);
  });

  test('a failed load can be retried', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(loadSpeciesNames()).rejects.toThrow(/503/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => table }));
    await expect(loadSpeciesNames()).resolves.toEqual(table);
  });
});
