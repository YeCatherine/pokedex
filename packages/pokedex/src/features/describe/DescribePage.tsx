import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { createVisualSearch, describeEntry, FeatureKind, VisualHit } from '@pokedex/core';
import useUrlDraft from '../../Hooks/useUrlDraft';
import useVisualIndex from './useVisualIndex';
import useSemanticModel from './semantic/useSemanticModel';
import ModelCard from './semantic/ModelCard';
import { mergeTiers, semanticSearch, type MergedHit, type SemanticHit } from './semantic/rank';
import { PageState, Skeleton } from '../../Components/UI/kit';
import { DESCRIBE_ANSWER_AVAILABLE, SPRITE_BASE_URL } from '../../config';
import useDescribeAnswer from './useDescribeAnswer';
import AnswerPanel from './AnswerPanel';
import './describe.css';

const EXAMPLES = ['small yellow fox', 'blue fish with crystal fins', 'red moth that glows', 'round white puff'];

const KIND_LABEL: Record<FeatureKind, string> = {
  colour: 'colour',
  shape: 'shape',
  size: 'size',
  habitat: 'habitat',
  kind: 'kind',
  type: 'type',
  name: 'name',
  description: 'description'
};

/** "yellow (colour), golden → yellow (colour)": every fuzzy hit says why. */
const why = (hit: VisualHit) =>
  hit.matched.map((m) =>
    m.term === m.feature ? `${m.feature} (${KIND_LABEL[m.kind]})` : `${m.term} → ${m.feature} (${KIND_LABEL[m.kind]})`
  );

const reasons = (hit: MergedHit) => [
  ...(hit.fuzzy ? why(hit.fuzzy) : []),
  ...(hit.semantic ? [`similar meaning (${hit.semantic.similarity.toFixed(2)})`] : [])
];

/**
 * Find a creature by what it looks like. Word matching (fuzzy, synonyms,
 * typos) always runs on this device over the visual index; with the
 * optional in-browser model installed, results also rank by meaning
 * (embeddings), fused with reciprocal rank fusion. Every result says why.
 */
const DescribePage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useUrlDraft(q);
  const input = useRef<HTMLInputElement>(null);
  const state = useVisualIndex();
  const index = state.status === 'ready' ? state.index : undefined;
  const search = useMemo(() => (index ? createVisualSearch(index.entries) : undefined), [index]);
  const fuzzy = useMemo(() => (search && q.trim() ? search(q, 12) : []), [search, q]);
  const model = useSemanticModel(index);
  const { embedQuery, vectors } = model;
  const modelReady = model.state.status === 'ready';
  const server = useDescribeAnswer(q);
  const [semantic, setSemantic] = useState<{ q: string; hits: SemanticHit[] }>();

  useEffect(() => {
    let live = true;
    if (!index || !modelReady || !q.trim()) return undefined;
    embedQuery(q).then((vector) => {
      if (live && vector && vectors.current)
        setSemantic({ q, hits: semanticSearch(vector, vectors.current, index.entries) });
    });
    return () => {
      live = false;
    };
  }, [index, modelReady, q, embedQuery, vectors]);

  const withMeaning = modelReady && semantic?.q === q;
  const hits: MergedHit[] = withMeaning
    ? mergeTiers(fuzzy, semantic.hits)
    : fuzzy.map((hit) => ({ entry: hit.entry, score: hit.score, fuzzy: hit }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (!next) {
      input.current?.focus();
      return;
    }
    setParams({ q: next });
  };

  if (state.status === 'error') {
    return (
      <div className="page describe-page">
        <PageState
          tone="danger"
          title="Describe it is not available right now"
          description="The visual index could not be loaded. Everything else in the Pokédex still works."
        />
      </div>
    );
  }

  let status = '';
  if (state.status === 'loading' && q) status = 'Loading the visual index…';
  if (search && q.trim())
    status = hits.length
      ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'} for “${q}”`
      : `Nothing matches “${q}”`;

  return (
    <div className="page describe-page">
      <div className="page-heading">
        <h1>Describe it</h1>
      </div>
      <p className="describe-intro">Describe a creature by its colour, shape, size or where it lives.</p>
      <form role="search" className="ask-form" onSubmit={submit}>
        <label htmlFor="describe-q">What does it look like?</label>
        <div className="ask-form__row">
          <input
            id="describe-q"
            ref={input}
            type="search"
            name="q"
            value={draft}
            maxLength={200}
            autoComplete="off"
            aria-describedby="describe-hint"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="forma-button">
            Search
          </button>
        </div>
        <p id="describe-hint" className="ask-form__hint">
          Try:{' '}
          {EXAMPLES.map((example, i) => (
            <React.Fragment key={example}>
              {i > 0 && ', '}
              <Link to={`?q=${encodeURIComponent(example)}`}>{example}</Link>
            </React.Fragment>
          ))}
        </p>
      </form>
      {index && <ModelCard state={model.state} onInstall={model.install} onRemove={model.remove} />}
      <p className="ask-status" role="status" aria-live="polite">
        {status}
      </p>
      {state.status === 'loading' && q && <Skeleton height="10rem" radius="var(--forma-radius-card)" />}
      {DESCRIBE_ANSWER_AVAILABLE && q.trim() && <AnswerPanel state={server.state} onRequest={server.request} />}
      {hits.length > 0 && (
        <>
          <p className="describe-tier">
            <span className="describe-tier__badge">{withMeaning ? 'Meaning + word match' : 'Fuzzy match'}</span> on this
            device, from {index?.source}
          </p>
          <ol className="describe-results" aria-label="Matches">
            {hits.map((hit) => (
              <li key={hit.entry.name} className="describe-result">
                <img
                  className="describe-result__img"
                  src={`${SPRITE_BASE_URL}/${hit.entry.id}.png`}
                  alt=""
                  width={72}
                  height={72}
                  loading="lazy"
                />
                <div className="describe-result__body">
                  <Link className="describe-result__name" to={`/pokemon/${hit.entry.name}`}>
                    {hit.entry.name}
                  </Link>
                  <p className="describe-result__text">{describeEntry(hit.entry)}</p>
                  <p className="describe-result__why">Matched: {reasons(hit).join(', ')}</p>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
};

export default DescribePage;
