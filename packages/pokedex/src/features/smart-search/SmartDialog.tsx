import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

const focusableWithin = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex !== -1 && !el.closest('[hidden], [inert]')
  );

type Props = {
  open: boolean;
  /** Escape, the backdrop or the close button. */
  onDismiss: () => void;
  labelledBy: string;
  /** Receives focus when the dialog opens. */
  initialFocus: React.RefObject<HTMLElement | null>;
  /** False when the dialog closes because a link inside it was followed: the new page keeps focus. */
  restoreFocus: React.MutableRefObject<boolean>;
  children: React.ReactNode;
};

/**
 * The popup's modal shell. It renders into <body>, outside the app root,
 * and makes the app inert while open, so neither focus nor a screen reader
 * can wander behind it; Tab cycles inside; Escape and the backdrop close
 * it; focus goes back to whatever opened it.
 */
const SmartDialog: React.FC<Props> = ({ open, onDismiss, labelledBy, initialFocus, restoreFocus, children }) => {
  const panel = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  // Before paint: remember the opener while it still has focus.
  useLayoutEffect(() => {
    if (!open) return undefined;
    opener.current = document.activeElement;
    restoreFocus.current = true;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      root?.removeAttribute('inert');
      document.body.style.overflow = overflow;
      const target = opener.current;
      if (restoreFocus.current && target instanceof HTMLElement && document.contains(target)) target.focus();
    };
  }, [open, restoreFocus]);

  useEffect(() => {
    if (open) (initialFocus.current ?? panel.current)?.focus();
  }, [open, initialFocus]);

  // Escape, the Tab cycle and the backdrop, as native listeners on the shell.
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    const dialog = panel.current;
    const backdrop = overlay.current;
    if (!open || !dialog || !backdrop) return undefined;
    const keydown = (event: KeyboardEvent) => onKeyDown(event, dialog, () => dismissRef.current());
    const mousedown = (event: MouseEvent) => {
      if (event.target !== backdrop) return;
      event.preventDefault();
      dismissRef.current();
    };
    dialog.addEventListener('keydown', keydown);
    backdrop.addEventListener('mousedown', mousedown);
    return () => {
      dialog.removeEventListener('keydown', keydown);
      backdrop.removeEventListener('mousedown', mousedown);
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div ref={overlay} className="smart-overlay">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className="smart-dialog"
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

/** Escape dismisses; Tab and Shift+Tab cycle inside the dialog. */
function onKeyDown(event: KeyboardEvent, dialog: HTMLElement, dismiss: () => void) {
  if (event.key === 'Escape') {
    event.stopPropagation();
    event.preventDefault();
    dismiss();
    return;
  }
  if (event.key !== 'Tab') return;
  const items = focusableWithin(dialog);
  if (items.length === 0) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement as HTMLElement | null;
  const inside = active ? items.includes(active) : false;
  if (event.shiftKey && (!inside || active === first)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (!inside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

export default SmartDialog;
