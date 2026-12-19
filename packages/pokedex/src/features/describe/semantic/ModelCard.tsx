import React from 'react';
import { Button } from '../../../Components/UI/kit';
import type { ModelState } from './useSemanticModel';
import { MODEL_ID, MODEL_SIZE_MB } from './protocol';

const saveData = () =>
  typeof navigator !== 'undefined' &&
  Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

/** Opt-in for the in-browser model: nothing downloads until the user asks. */
const ModelCard: React.FC<{ state: ModelState; onInstall: () => void; onRemove: () => void }> = ({
  state,
  onInstall,
  onRemove
}) => (
  <section className="model-card" aria-labelledby="model-card-title">
    <h2 id="model-card-title" className="model-card__title">
      Smarter search on this device
    </h2>
    {state.status === 'off' && (
      <>
        <p>
          Download a small language model ({MODEL_ID}, about {MODEL_SIZE_MB} MB) once. It finds creatures by meaning,
          not only by matching words, runs entirely in your browser, and keeps working offline.
        </p>
        {saveData() && <p className="model-card__warn">Your browser asks to save data: this download is optional.</p>}
        <Button variant="secondary" onPress={onInstall}>
          Download model ({MODEL_SIZE_MB} MB)
        </Button>
      </>
    )}
    {state.status === 'downloading' && (
      <>
        <p>Downloading the model… {state.total ? `${mb(state.loaded)} of ${mb(state.total)} MB` : ''}</p>
        <progress
          className="model-card__progress"
          aria-label="Model download"
          value={state.total ? state.loaded : undefined}
          max={state.total || undefined}
        />
      </>
    )}
    {state.status === 'indexing' && (
      <>
        <p>
          Preparing the catalogue on this device… {state.done} of {state.total}
        </p>
        <progress
          className="model-card__progress"
          aria-label="Preparing the catalogue"
          value={state.done}
          max={state.total}
        />
      </>
    )}
    {state.status === 'ready' && (
      <>
        <p>
          The model is ready ({state.device === 'webgpu' ? 'WebGPU' : 'WebAssembly'}, loaded in{' '}
          {(state.loadMs / 1000).toFixed(1)} s). Results now combine meaning and word matches.
        </p>
        <Button variant="ghost" onPress={onRemove}>
          Remove model
        </Button>
      </>
    )}
    {state.status === 'error' && (
      <>
        <p role="alert">The model could not be loaded: {state.message}. Word matching still works.</p>
        <Button variant="ghost" onPress={onRemove}>
          Reset
        </Button>
      </>
    )}
  </section>
);

export default ModelCard;
