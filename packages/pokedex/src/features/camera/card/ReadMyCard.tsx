import React, { useId, useRef, useState } from 'react';
import { Button } from '../../../shared/ui/kit';
import { LANGUAGES, NATIVE_NAMES, isLanguage, rich, useI18n, type Language } from '../../../i18n';
import ImagePicker from '../ImagePicker';
import SpeciesResults from '../SpeciesResults';
import { useCameraText } from '../messages';
import type { CardRead } from './readCard';
import { readerSizeMb } from './languages';
import useCardReader from './useCardReader';
// The opt-in card looks like the Describe model's (same classes).
import '../../describe/describe.css';

type Read =
  | { state: 'idle' }
  | { state: 'reading'; id: number }
  | ({ state: 'done'; id: number; ms: number } & CardRead)
  | { state: 'failed'; id: number };

const useReaderFor = (language: Language) => useCardReader({ language });

/**
 * "Read my card": a photo of a trading card in, the species printed on it
 * out. Says "not sure" and offers the likely ones when the read is weak.
 */
const ReadMyCard: React.FC<{ useReader?: typeof useReaderFor }> = ({ useReader = useReaderFor }) => {
  const t = useCameraText();
  const id = useId();
  const { language: appLanguage } = useI18n();
  const [language, setLanguage] = useState<Language>(appLanguage);
  const reader = useReader(language);
  const [read, setRead] = useState<Read>({ state: 'idle' });
  const latest = useRef(0);
  const { status } = reader.state;
  const size = readerSizeMb(language);

  const onLanguage = (value: string) => {
    if (!isLanguage(value)) return;
    // An answer still on its way was read in the other language.
    latest.current++;
    setRead({ state: 'idle' });
    setLanguage(value);
  };

  const onPick = async (file: File) => {
    const mine = ++latest.current;
    setRead({ state: 'reading', id: mine });
    try {
      const result = await reader.read(file);
      if (mine === latest.current) setRead({ state: 'done', id: mine, ...result });
    } catch {
      if (mine === latest.current) setRead({ state: 'failed', id: mine });
    }
  };

  const match = read.state === 'done' ? read.match : undefined;
  // Sure: that one creature. Not sure: the likely ones to choose from.
  const shown = match?.status === 'match' ? match.candidates.slice(0, 1) : (match?.candidates ?? []);
  const message = () => {
    if (read.state === 'reading') return t('card.reading');
    if (read.state === 'failed') return t('who.failed');
    if (!match) return '';
    if (match.status === 'match') return t('card.match', { name: match.candidates[0].name });
    return t(match.status === 'unsure' ? 'card.unsure' : 'card.none');
  };

  return (
    <div className="camera-card">
      <div className="camera-field">
        <label htmlFor={`${id}-language`}>{t('card.language')}</label>
        <select
          id={`${id}-language`}
          className="camera-select"
          value={language}
          onChange={(event) => onLanguage(event.currentTarget.value)}
        >
          {LANGUAGES.map((code) => (
            <option key={code} value={code} lang={code}>
              {NATIVE_NAMES[code]}
            </option>
          ))}
        </select>
      </div>
      <section className="model-card" aria-labelledby={`${id}-title`} data-reader-state={status}>
        <h2 id={`${id}-title`} className="model-card__title">
          {t('card.title')}
        </h2>
        {status === 'off' && <p>{t('card.offer', { size, languages: NATIVE_NAMES[language] })}</p>}
        {reader.state.status === 'error' && (
          <p role="alert">{rich(t('card.error'), { reason: <span lang="en">{reader.state.message}</span> })}</p>
        )}
        {(status === 'off' || status === 'error') && (
          <Button variant="secondary" onPress={reader.install}>
            {t('card.download', { size })}
          </Button>
        )}
        {status === 'loading' && (
          <>
            <p>{t('card.loading')}</p>
            <progress className="model-card__progress" aria-label={t('card.loading')} />
          </>
        )}
        {status === 'ready' && (
          <>
            <p>{t('card.ready')}</p>
            <Button variant="ghost" onPress={reader.remove}>
              {t('card.remove')}
            </Button>
          </>
        )}
      </section>
      <ImagePicker onPick={onPick} disabled={status !== 'ready'} />
      <p
        className="camera-status"
        role="status"
        aria-live="polite"
        data-read-id={read.state === 'idle' ? undefined : read.id}
        data-read-state={read.state}
        data-read-ms={read.state === 'done' ? read.ms : undefined}
        data-card-status={match?.status}
        data-card-species={match?.candidates.map((c) => c.speciesId).join(' ')}
      >
        {message()}
      </p>
      {shown.length > 0 && (
        <>
          <h2 className="camera-results__title">{t('card.resultsLabel')}</h2>
          <SpeciesResults speciesIds={shown.map((c) => c.speciesId)} label={t('card.resultsLabel')} />
        </>
      )}
    </div>
  );
};

export default ReadMyCard;
