import { useEffect, useState } from 'react';
import useCollection from '../shared/hooks/useCollection';
import { saveCaptureForOffline } from './saveForOffline';

/**
 * Keeps every captured species saved for offline use, wherever the app is
 * opened: captures from before offline saving existed, captures made while
 * offline (saved when the connection returns), and the whole collection
 * again after a release that changed the cache version. Species already
 * saved are skipped, so a visit costs a cache lookup each.
 */
export default function useSavedCollection(): void {
  const { entries } = useCollection();
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const key = entries.map((entry) => entry.name).join('\n');

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    if (!online) return;
    entries.forEach((entry) => void saveCaptureForOffline(entry));
    // Keyed on the entry names: entries is a new array on every store update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, online]);
}
