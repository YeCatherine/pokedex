import React from 'react';
import { Button } from '../../../Components/UI/kit';
import type { ModelState } from './useSemanticModel';
import { MODEL_ID, MODEL_SIZE_MB } from './protocol';
import { rich, useI18n } from '../../../i18n';

const saveData = () =>
  typeof navigator !== 'undefined' &&
  Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

/** Names of the in-browser backends: the same in every language. */
const DEVICE = { webgpu: 'WebGPU', wasm: 'WebAssembly' };

/** Opt-in for the in-browser model: nothing downloads until the user asks. */
const ModelCard: React.FC<{ state: ModelState; onInstall: () => void; onRemove: () => void }> = ({
  state,
  onInstall,
  onRemove
}) => {
  const { t, formatNumber } = useI18n();
  const one = (n: number) => formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <section className="model-card" aria-labelledby="model-card-title">
      <h2 id="model-card-title" className="model-card__title">
        {t('model.title')}
      </h2>
      {state.status === 'off' && (
        <>
          <p>{t('model.offer', { model: MODEL_ID, size: MODEL_SIZE_MB })}</p>
          {saveData() && <p className="model-card__warn">{t('model.saveData')}</p>}
          <Button variant="secondary" onPress={onInstall}>
            {t('model.download', { size: MODEL_SIZE_MB })}
          </Button>
        </>
      )}
      {state.status === 'downloading' && (
        <>
          <p>
            {t('model.downloading')}{' '}
            {state.total ? t('model.progress', { loaded: one(mb(state.loaded)), total: one(mb(state.total)) }) : ''}
          </p>
          <progress
            className="model-card__progress"
            aria-label={t('model.downloadLabel')}
            value={state.total ? state.loaded : undefined}
            max={state.total || undefined}
          />
        </>
      )}
      {state.status === 'indexing' && (
        <>
          <p>{t('model.indexing', { done: state.done, total: state.total })}</p>
          <progress
            className="model-card__progress"
            aria-label={t('model.indexingLabel')}
            value={state.done}
            max={state.total}
          />
        </>
      )}
      {state.status === 'ready' && (
        <>
          <p>
            {t('model.ready', {
              device: state.device === 'webgpu' ? DEVICE.webgpu : DEVICE.wasm,
              seconds: one(state.loadMs / 1000)
            })}
          </p>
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

export default ModelCard;
