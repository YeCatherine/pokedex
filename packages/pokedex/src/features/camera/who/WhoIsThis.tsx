import React, { useRef, useState } from 'react';
import ImagePicker from '../ImagePicker';
import SpeciesResults from '../SpeciesResults';
import ClipModelCard from './ClipModelCard';
import useClipModel from '../clip/useClipModel';
import type { ClipHit } from '../clip/protocol';
import { CLIP_INDEX_URL, CLIP_MODEL_HOST } from '../config';
import { toPixels } from '../image';
import { useCameraText } from '../messages';

/** How many species to show for a photo. */
export const RESULTS = 5;

type Search =
  | { state: 'idle' }
  | { state: 'searching'; id: number }
  | { state: 'done'; id: number; hits: ClipHit[]; ms: number }
  | { state: 'failed'; id: number };

/** "Who is this?": a photo in, the closest species out (CLIP, in this browser). */
const WhoIsThis: React.FC<{ model?: ReturnType<typeof useClipModel> }> = ({ model: given }) => {
  const t = useCameraText();
  const own = useClipModel({
    indexUrl: CLIP_INDEX_URL,
    modelHost: CLIP_MODEL_HOST ? new URL(CLIP_MODEL_HOST, window.location.href).href : undefined
  });
  const model = given ?? own;
  const [search, setSearch] = useState<Search>({ state: 'idle' });
  const latest = useRef(0);
  const ready = model.state.status === 'ready';

  const onPick = async (file: File) => {
    const id = ++latest.current;
    setSearch({ state: 'searching', id });
    try {
      const { hits, ms } = await model.search(await toPixels(file), RESULTS);
      // A newer photo wins over a slower, older search.
      if (id === latest.current) setSearch({ state: 'done', id, hits, ms });
    } catch {
      if (id === latest.current) setSearch({ state: 'failed', id });
    }
  };

  const status =
    search.state === 'searching'
      ? t('who.searching')
      : search.state === 'done'
        ? t('who.results', { ms: search.ms })
        : search.state === 'failed'
          ? t('who.failed')
          : ready
            ? ''
            : t('who.needModel');

  return (
    <div className="camera-who">
      <ClipModelCard state={model.state} onInstall={model.install} onRemove={model.remove} />
      <ImagePicker onPick={onPick} disabled={!ready} />
      <p
        className="camera-status"
        role="status"
        aria-live="polite"
        data-search-id={search.state === 'idle' ? undefined : search.id}
        data-search-state={search.state}
        data-search-ms={search.state === 'done' ? search.ms : undefined}
      >
        {status}
      </p>
      {search.state === 'done' && (
        <>
          <h2 className="camera-results__title">{t('who.resultsLabel')}</h2>
          <SpeciesResults speciesIds={search.hits.map((h) => h.speciesId)} label={t('who.resultsLabel')} />
        </>
      )}
    </div>
  );
};

export default WhoIsThis;
