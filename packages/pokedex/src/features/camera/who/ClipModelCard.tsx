import React from 'react';
import { Button } from '../../../shared/ui/kit';
import { rich } from '../../../i18n';
import { CLIP_MODEL, CLIP_SIZE_MB } from '../clip/protocol';
import type { ClipState } from '../clip/useClipModel';
import { useCameraText } from '../messages';
// The opt-in card looks like the Describe model's (same classes).
import '../../describe/describe.css';

const saveData = () =>
  typeof navigator !== 'undefined' &&
  Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

/** Backend names are the same in every language. */
const DEVICE = { webgpu: 'WebGPU', wasm: 'WebAssembly' };

/** Opt-in for the CLIP model: size up front, progress while it downloads, a way to remove it. */
const ClipModelCard: React.FC<{ state: ClipState; onInstall: () => void; onRemove: () => void }> = ({
  state,
  onInstall,
  onRemove
}) => {
  const t = useCameraText();
  return (
    <section
      className="model-card"
      aria-labelledby="clip-model-title"
      data-model-state={state.status}
      data-device={state.status === 'ready' ? state.device : undefined}
    >
      <h2 id="clip-model-title" className="model-card__title">
        {t('model.title')}
      </h2>
      {state.status === 'off' && (
        <>
          <p>{t('model.offer', { model: CLIP_MODEL, size: CLIP_SIZE_MB })}</p>
          {saveData() && <p className="model-card__warn">{t('model.saveData')}</p>}
          <Button variant="secondary" onPress={onInstall}>
            {t('model.download', { size: CLIP_SIZE_MB })}
          </Button>
        </>
      )}
      {state.status === 'downloading' && (
        <>
          <p>
            {t('model.downloading')}{' '}
            {state.total ? t('model.progress', { loaded: mb(state.loaded), total: mb(state.total) }) : ''}
          </p>
          <progress
            className="model-card__progress"
            aria-label={t('model.downloadLabel')}
            value={state.total ? state.loaded : undefined}
            max={state.total || undefined}
          />
        </>
      )}
      {state.status === 'ready' && (
        <>
          <p>{t('model.ready', { device: DEVICE[state.device], seconds: Math.round(state.loadMs / 100) / 10 })}</p>
          <Button variant="ghost" onPress={onRemove}>
            {t('model.remove')}
          </Button>
        </>
      )}
      {state.status === 'error' && (
        <>
          <p role="alert">{rich(t('model.error'), { reason: <span lang="en">{state.message}</span> })}</p>
          <Button variant="ghost" onPress={onRemove}>
            {t('model.reset')}
          </Button>
        </>
      )}
    </section>
  );
};

export default ClipModelCard;
