import React from 'react';
import { SearchIcon } from '../../Components/Layout/icons';
import { useT } from '../../i18n';
import { smartSearch } from './store';
import { SHORTCUTS_ARIA, shortcutHint } from './shortcuts';

/** The toolbar's search action: opens the Smart search popup; shows its shortcut. */
const SmartSearchButton: React.FC<{ variant?: 'toolbar' | 'bar' }> = ({ variant = 'toolbar' }) => {
  const t = useT();
  const label = t('smart.title');
  return (
    <button
      type="button"
      className={`smart-trigger smart-trigger--${variant} forma-focusable`}
      aria-label={label}
      aria-keyshortcuts={SHORTCUTS_ARIA}
      aria-haspopup="dialog"
      title={variant === 'toolbar' ? t('smart.shortcut', { label, key: shortcutHint() }) : undefined}
      onClick={() => smartSearch.open()}
    >
      <SearchIcon />
      {variant === 'toolbar' ? (
        // The shortcut is drawn by CSS (data-key): a hint, not part of the button's name.
        <span className="smart-trigger__hint" data-key={shortcutHint()} aria-hidden="true" />
      ) : (
        <span aria-hidden="true">{t('smart.short')}</span>
      )}
    </button>
  );
};

export default SmartSearchButton;
