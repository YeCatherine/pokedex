import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompareCreature, CompareProps } from '../../contracts/compare';

export type CompareColumn =
  | { name: string; status: 'loading' }
  | { name: string; status: 'missing' }
  | { name: string; status: 'error' }
  | { name: string; status: 'ready'; creature: CompareCreature };

/**
 * Loads each selected creature once. A creature removed from the selection
 * has its request aborted, and an answer that arrives after that is
 * ignored, so the table only ever shows the current selection.
 */
export function useCompareData(
  names: string[],
  load: CompareProps['load']
): { columns: CompareColumn[]; retry: (name: string) => void } {
  const [results, setResults] = useState<Record<string, CompareColumn>>({});
  const requests = useRef(new Map<string, AbortController>());

  const start = useCallback(
    (name: string) => {
      requests.current.get(name)?.abort();
      const controller = new AbortController();
      requests.current.set(name, controller);
      setResults((current) => ({ ...current, [name]: { name, status: 'loading' } }));
      load(name, controller.signal)
        .then((creature) => {
          if (controller.signal.aborted) return;
          setResults((current) => ({
            ...current,
            [name]: creature ? { name, status: 'ready', creature } : { name, status: 'missing' }
          }));
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResults((current) => ({ ...current, [name]: { name, status: 'error' } }));
        });
    },
    [load]
  );

  useEffect(() => {
    // Drop what is no longer selected; load what is new.
    requests.current.forEach((controller, name) => {
      if (!names.includes(name)) {
        controller.abort();
        requests.current.delete(name);
      }
    });
    setResults((current) => Object.fromEntries(Object.entries(current).filter(([name]) => names.includes(name))));
    names.filter((name) => !requests.current.has(name)).forEach(start);
  }, [names, start]);

  useEffect(() => {
    const active = requests.current;
    return () => {
      active.forEach((controller) => controller.abort());
      active.clear();
    };
  }, []);

  return {
    columns: names.map((name) => results[name] ?? { name, status: 'loading' }),
    retry: start
  };
}
