import React, { useEffect, useId, useRef, useState } from 'react';
import { IconButton } from '../../Components/UI/kit';
import { MoreIcon } from '../../Components/Layout/icons';
import { useThemePreference, type ThemePreference } from '../../theme/theme';
import { useT } from '../../i18n';
import './smart-search.css';

const THEMES: ThemePreference[] = ['dark', 'light', 'system'];

const focusables = (root: HTMLElement) =>
  Array.from(
    root.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled])')
  ).filter((el) => !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked));

/**
 * The toolbar's ⋮ "More options": a disclosure (button + panel) holding the
 * language and the theme (Dark / Light / System). Escape and a click
 * outside close it, focus goes back to the button; the theme is a native
 * radio group, so the arrow keys choose.
 */
const MoreMenu: React.FC<{ language: React.ReactNode }> = ({ language }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [preference, setPreference] = useThemePreference();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const focusFirst = useRef(false);
  const id = useId();
  const buttonId = `${id}-button`;

  useEffect(() => {
    if (!open) return undefined;
    if (focusFirst.current && panel.current) {
      focusFirst.current = false;
      focusables(panel.current)[0]?.focus();
    }
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !root.current?.contains(document.activeElement)) return;
      event.stopPropagation();
      setOpen(false);
      document.getElementById(buttonId)?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open, buttonId]);

  return (
    <div className="more-menu" ref={root}>
      <IconButton
        id={buttonId}
        variant="ghost"
        className="more-menu__button"
        label={t('menu.button')}
        title={t('menu.button')}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        icon={<MoreIcon />}
        onPress={() => setOpen((o) => !o)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusFirst.current = true;
            setOpen(true);
          }
        }}
      />
      <div ref={panel} id={`${id}-panel`} className="more-menu__panel" hidden={!open}>
        {open && (
          <>
            <div role="group" aria-labelledby={`${id}-language`} className="more-menu__section">
              <span id={`${id}-language`} className="more-menu__heading">
                {t('language.label')}
              </span>
              {language}
            </div>
            <div role="radiogroup" aria-labelledby={`${id}-theme`} className="more-menu__section">
              <span id={`${id}-theme`} className="more-menu__heading">
                {t('menu.theme')}
              </span>
              <div className="theme-choices">
                {THEMES.map((theme) => (
                  <label key={theme} className="theme-choice">
                    <input
                      type="radio"
                      name={`${id}-theme`}
                      value={theme}
                      checked={preference === theme}
                      onChange={() => setPreference(theme)}
                    />
                    <span>{t(`theme.${theme}`)}</span>
                  </label>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default MoreMenu;
