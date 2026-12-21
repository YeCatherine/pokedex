import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MyGlobalContext } from '../Services/Context';
import {
  browserLanguages,
  DEFAULT_LANGUAGE,
  detectLanguage,
  isLanguage,
  Language,
  readSavedLanguage,
  saveLanguage
} from './languages';
import { createTranslator, DICTIONARIES, Translator } from './translate';
import { loadSpeciesNames, nameIn, SpeciesNames } from './speciesNames';

export interface I18n extends Translator {
  language: Language;
  /** Ignores values that are not a supported language. */
  setLanguage: (language: string) => void;
  /**
   * The creature's name in the chosen language. English (and any name the
   * table lacks, or while it loads) keeps the PokeAPI name the app shows today.
   */
  nameOf: (slug: string, id?: number) => string;
}

const make = (language: Language, setLanguage: (language: string) => void, names: SpeciesNames | undefined): I18n => ({
  ...createTranslator(language, DICTIONARIES[language]),
  language,
  setLanguage,
  nameOf: (slug, id) => (language === DEFAULT_LANGUAGE ? slug : (nameIn(names, id, language) ?? slug))
});

/** Without a provider (unit tests of single components) everything is English. */
const I18nContext = createContext<I18n>(make(DEFAULT_LANGUAGE, () => undefined, undefined));

/**
 * Holds the UI language: the saved choice, else the browser's best match,
 * else English. Saves changes, keeps <html lang> in step and loads creature
 * names on first use of a non-English language. Also provides the older
 * MyGlobalContext ({ language, setLanguage }) for code that still reads it.
 */
export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() =>
    detectLanguage(readSavedLanguage(), browserLanguages())
  );
  const [names, setNames] = useState<SpeciesNames>();

  const setLanguage = useCallback((next: string) => {
    if (!isLanguage(next)) return;
    setLanguageState(next);
    saveLanguage(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (language === DEFAULT_LANGUAGE || names) return undefined;
    let live = true;
    // A failed load leaves the PokeAPI names in place; the next language change retries.
    loadSpeciesNames().then(
      (table) => live && setNames(table),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [language, names]);

  const value = useMemo(() => make(language, setLanguage, names), [language, setLanguage, names]);
  const legacy = useMemo(() => ({ language, setLanguage }), [language, setLanguage]);

  return (
    <I18nContext.Provider value={value}>
      <MyGlobalContext.Provider value={legacy}>{children}</MyGlobalContext.Provider>
    </I18nContext.Provider>
  );
};

/** Everything: language, setLanguage, t, plural, formatNumber, formatUnit, nameOf. */
export const useI18n = (): I18n => useContext(I18nContext);

/** Just the translate function. */
export const useT = (): I18n['t'] => useContext(I18nContext).t;
