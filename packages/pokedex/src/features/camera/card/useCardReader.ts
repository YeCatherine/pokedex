import { useCallback, useEffect, useRef, useState } from 'react';
import { isLanguage, type Language } from '../../../i18n';
import { whenOfflineReady } from '../whenOfflineReady';
import type { CardEngine } from './engine';
import { forgetReader } from './forgetReader';
import { readCard, type CardRead } from './readCard';

export type ReaderState =
  { status: 'off' } | { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string };

/** The languages whose text data is on this device, as a JSON list. */
export const INSTALLED_KEY = 'camera-card-languages';

const installedLanguages = (): Language[] => {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(INSTALLED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(isLanguage) : [];
  } catch {
    return [];
  }
};
const remember = (language: Language) =>
  window.localStorage.setItem(INSTALLED_KEY, JSON.stringify([...new Set([...installedLanguages(), language])]));

const defaultEngine = (language: Language) => import('./engine').then((m) => m.createEngine(language));

interface Options {
  /** The language printed on the card. */
  language: Language;
  createEngine?: (language: Language) => Promise<CardEngine>;
  forget?: () => Promise<void>;
}

/**
 * The opt-in text reader for "Read my card". Nothing downloads until
 * install(); a language that finished downloading once loads by itself on
 * later visits, offline too. Changing the language stops the engine.
 */
const useCardReader = ({ language, createEngine = defaultEngine, forget = forgetReader }: Options) => {
  const [state, setState] = useState<ReaderState>({ status: 'off' });
  const engine = useRef<CardEngine | undefined>(undefined);
  /** Goes up on every start and stop, so an engine that arrives late knows it is not wanted. */
  const turn = useRef(0);
  const cancelWait = useRef<(() => void) | undefined>(undefined);

  const stop = useCallback(() => {
    turn.current++;
    cancelWait.current?.();
    engine.current?.stop();
    engine.current = undefined;
  }, []);

  const install = useCallback(() => {
    stop();
    const mine = turn.current;
    setState({ status: 'loading' });
    cancelWait.current = whenOfflineReady(() => {
      createEngine(language).then(
        (ready) => {
          if (mine !== turn.current) return ready.stop();
          engine.current = ready;
          remember(language);
          setState({ status: 'ready' });
        },
        (error: unknown) => {
          if (mine !== turn.current) return;
          setState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
        }
      );
    });
  }, [createEngine, language, stop]);

  useEffect(() => {
    if (installedLanguages().includes(language)) install();
    else setState({ status: 'off' });
    return stop;
  }, [install, language, stop]);

  const remove = useCallback(async () => {
    stop();
    window.localStorage.removeItem(INSTALLED_KEY);
    await forget();
    setState({ status: 'off' });
  }, [forget, stop]);

  /** Reads one photo; `ms` covers decoding, text recognition and matching. */
  const read = useCallback(
    async (photo: Blob): Promise<CardRead & { ms: number }> => {
      const current = engine.current;
      if (!current) throw new Error('text reader not ready');
      const started = performance.now();
      const result = await readCard((image, look) => current.read(image, look), photo, language);
      return { ...result, ms: Math.round(performance.now() - started) };
    },
    [language]
  );

  return { state, install, remove, read };
};

export default useCardReader;
