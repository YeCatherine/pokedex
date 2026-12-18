import React, { useEffect, useState } from 'react';
import PokemonListService from '../../Services/PokemonListService';
import { useGlobalContext } from '../../Services/Context';

/** Language for creature names on detail pages. */
const LanguageSwitcher: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [languageList, setLanguageList] = useState<Array<string>>(['en']);
  const { language, setLanguage } = useGlobalContext();

  useEffect(() => {
    PokemonListService.getLanguages()
      .then((response) => {
        setLanguageList(response.data.results.map((entry: { name: string }) => entry.name));
      })
      .catch((e: unknown) => {
        console.log(e);
      });
  }, []);

  return (
    <label className={`select-field language-switcher ${className}`.trim()}>
      <span className="visually-hidden">Language</span>
      <select name="languages" value={language} onChange={(event) => setLanguage(event.target.value)}>
        {languageList.map((entry) => (
          <option key={entry} value={entry}>
            {entry}
          </option>
        ))}
      </select>
    </label>
  );
};

export default LanguageSwitcher;
