import { useEffect } from 'react';

/** Where typing "/" is text, not the shortcut. */
const isTyping = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
};

/** Ctrl+K / ⌘K anywhere, and "/" outside text fields, as in most search-first apps. */
export const isSmartSearchShortcut = (event: KeyboardEvent): boolean => {
  if (event.defaultPrevented || event.isComposing || event.altKey) return false;
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'k') return true;
  return event.key === '/' && !event.ctrlKey && !event.metaKey && !isTyping(event.target);
};

export const SHORTCUTS_ARIA = 'Control+K Meta+K /';

/** Calls `onShortcut` for the Smart search shortcuts. */
export const useSmartSearchShortcuts = (onShortcut: () => void) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSmartSearchShortcut(event)) return;
      event.preventDefault();
      onShortcut();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onShortcut]);
};

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export const shortcutHint = (): string => {
  const platform =
    (typeof navigator !== 'undefined' &&
      ((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
        navigator.platform)) ||
    '';
  return /mac|iphone|ipad/i.test(platform) ? '⌘K' : 'Ctrl K';
};
