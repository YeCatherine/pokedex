import React from 'react';
import { LANGUAGES, NATIVE_NAMES, useI18n } from '../../i18n';
import '../../i18n/i18n.css';

/**
 * The UI language: a native select (arrow keys, type-ahead and the phone's
 * own picker work as everywhere else), each language named in its own words
 * and marked with its lang so screen readers pronounce it right.
 */
const LanguageSwitcher: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { language, setLanguage, t } = useI18n();
  return (
    <label className={`select-field language-switcher ${className}`.trim()}>
      <svg
        className="language-switcher__icon"
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
      </svg>
      <span className="visually-hidden">{t('language.label')}</span>
      <select name="languages" value={language} onChange={(event) => setLanguage(event.target.value)}>
        {LANGUAGES.map((code) => (
          <option key={code} value={code} lang={code}>
            {NATIVE_NAMES[code]}
          </option>
        ))}
      </select>
    </label>
  );
};

export default LanguageSwitcher;
