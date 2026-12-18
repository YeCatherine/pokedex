import { useEffect, useRef, useState } from 'react';
import { loadCardTypes } from '../Services/pokedexData';

/**
 * Types for the given card names, loaded in one request per change of the
 * name list. Known names are not asked for again. When the list changes or
 * the component unmounts, the request in flight is aborted, and an answer
 * that arrives after that is dropped, so an older search can never
 * overwrite a newer one. Failures leave cards without types. The request
 * starts after a short pause, so typing a search does not send one per key.
 */
export const CARD_TYPES_DELAY_MS = 150;

export default function useCardTypes(names: string[], delayMs = CARD_TYPES_DELAY_MS): Record<string, string[]> {
  const [types, setTypes] = useState<Record<string, string[]>>({});
  const known = useRef(types);
  known.current = types;
  const key = names.join('\n');

  useEffect(() => {
    const missing = names.filter((name) => !(name in known.current));
    if (!missing.length) {
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadCardTypes(missing, controller.signal)
        .then((found) => {
          if (!controller.signal.aborted) setTypes((current) => ({ ...current, ...found }));
        })
        .catch(() => {
          // Aborted, or the types could not be loaded: the cards show without them.
        });
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Keyed on the joined names (a new array each render); delayMs is fixed per caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return types;
}
