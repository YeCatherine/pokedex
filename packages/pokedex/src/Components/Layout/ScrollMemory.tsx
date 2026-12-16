import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** sessionStorage key; positions live as long as the tab's history does. */
export const SCROLL_STORE = 'pokedex-scroll';
/** History entries remembered; older ones are dropped first. */
const MAX_ENTRIES = 50;
/** Give up waiting for the page to grow tall enough after this many frames (~3 s). */
const MAX_FRAMES = 180;

type Positions = Array<[string, number]>;

const readPositions = (): Positions => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(SCROLL_STORE) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writePosition = (entry: string, y: number) => {
  try {
    const positions = readPositions().filter(([key]) => key !== entry);
    // Unrounded: on high-DPR screens positions are fractional CSS pixels.
    positions.push([entry, y]);
    sessionStorage.setItem(SCROLL_STORE, JSON.stringify(positions.slice(-MAX_ENTRIES)));
  } catch {
    // Storage full or blocked: positions are a nicety, not a requirement.
  }
};

/**
 * Scroll positions per history entry, so browser back/forward (and the app's
 * Back control) return to where the visitor was, even across a reload.
 *
 * - PUSH (following a link) opens the new page at the top.
 * - POP (back, forward, reload) restores the entry's saved position once the
 *   page is ready: nothing in main is aria-busy and the page is tall enough.
 *   The visitor scrolling, touching or pressing a key cancels the restore.
 * - REPLACE (search and sort updating the URL) leaves the scroll alone.
 *
 * The entry is keyed by history key plus URL, so a later visit to another
 * URL in the same tab never inherits a stale position.
 */
const ScrollMemory = (): null => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const entry = `${location.key}|${location.pathname}${location.search}`;
  const current = useRef(entry);
  const restoring = useRef(false);

  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (!restoring.current) writePosition(current.current, window.scrollY);
      });
    };
    // A link click navigates before the next frame: save the position now.
    const onClick = () => {
      if (!restoring.current) writePosition(current.current, window.scrollY);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('click', onClick, true);
      window.cancelAnimationFrame(frame);
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    current.current = entry;
    if (navigationType === 'PUSH') {
      window.scrollTo(0, 0);
      return undefined;
    }
    if (navigationType !== 'POP') return undefined;
    const target = readPositions().find(([key]) => key === entry)?.[1];
    if (!target) {
      // Saved at the top, or never seen (first load): start at the top, not
      // where the previous page was.
      window.scrollTo(0, 0);
      return undefined;
    }

    restoring.current = true;
    let frame = 0;
    let frames = 0;
    const finish = () => {
      restoring.current = false;
      window.cancelAnimationFrame(frame);
      ['wheel', 'touchstart', 'keydown'].forEach((type) => window.removeEventListener(type, finish));
    };
    ['wheel', 'touchstart', 'keydown'].forEach((type) => window.addEventListener(type, finish, { passive: true }));
    const step = () => {
      const busy = document.querySelector('main [aria-busy="true"]');
      const room = document.documentElement.scrollHeight - window.innerHeight;
      if ((!busy && room >= target) || frames >= MAX_FRAMES) {
        window.scrollTo(0, Math.min(target, Math.max(room, 0)));
        finish();
        return;
      }
      frames += 1;
      frame = window.requestAnimationFrame(step);
    };
    step();
    return finish;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry]);

  return null;
};

export default ScrollMemory;
