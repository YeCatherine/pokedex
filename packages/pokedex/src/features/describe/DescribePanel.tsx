import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { createVisualSearch, describeEntry } from '@pokedex/core';
import useVisualIndex from './useVisualIndex';
import useSemanticModel from './semantic/useSemanticModel';
import ModelCard from './semantic/ModelCard';
import { mergeTiers, semanticSearch, type MergedHit, type SemanticHit } from './semantic/rank';
import { Skeleton } from '../../Components/UI/kit';
import { why } from './why';
import { DESCRIBE_ANSWER_AVAILABLE, SPRITE_BASE_URL } from '../../config';
import useDescribeAnswer from './useDescribeAnswer';
import AnswerPanel from './AnswerPanel';
import { rich, useI18n } from '../../i18n';
import './describe.css';

/** Examples offered under the field in the Describe mode. */
export const DESCRIBE_EXAMPLES = [
  'small yellow fox',
  'blue fish with crystal fins',
  'red moth that glows',
  'round white puff'
];

const reasons = (hit: MergedHit) => [
  ...(hit.fuzzy ? why(hit.fuzzy) : []),
  ...(hit.semantic ? [`similar meaning (${hit.semantic.similarity.toFixed(2)})`] : [])
];

/**
 * Describe mode of Smart search: find a creature by what it looks like. Word matching (fuzzy, synonyms,
 * typos) always runs on this device over the visual index; with the
 * optional in-browser model installed, results also rank by meaning
 * (embeddings), fused with reciprocal rank fusion. Every result says why.
 */
const DescribePanel: React.FC<{ q: string }> = ({ q }) => {
  const { t, plural } = useI18n();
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

  if (state.status === 'error') {
    return (
      <div className="describe-page smart-panel__body">
        <p className="notice notice--warning" role="alert">
          {t('describe.unavailable')}
        </p>
      </div>
    );
  }

  let status = '';
  if (state.status === 'loading' && q) status = t('describe.loading');
  if (search && q.trim())
    status = hits.length ? plural('search.matches', hits.length, { q }) : t('search.nothing', { q });

  return (
    <div className="describe-page smart-panel__body">
      {index && <ModelCard state={model.state} onInstall={model.install} onRemove={model.remove} />}
      <p className="ask-status" role="status" aria-live="polite">
        {status}
      </p>
      {state.status === 'loading' && q && <Skeleton height="10rem" radius="var(--forma-radius-card)" />}
      {DESCRIBE_ANSWER_AVAILABLE && q.trim() && <AnswerPanel state={server.state} onRequest={server.request} />}
      {hits.length > 0 && (
        <>
          <p className="describe-tier">
            {rich(t('describe.tier', { source: index?.source ?? '' }), {
              badge: (
                <span className="describe-tier__badge">
                  {t(withMeaning ? 'describe.tier.meaning' : 'describe.tier.fuzzy')}
                </span>
              )
            })}
          </p>
          <ol className="describe-results" aria-label={t('search.matchesLabel')}>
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
                  {/* Built from the English visual index. */}
                  <p className="describe-result__text" lang="en">
                    {describeEntry(hit.entry)}
                  </p>
                  <p className="describe-result__why">
                    {rich(t('search.matched'), { reasons: <span lang="en">{reasons(hit).join(', ')}</span> })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
};

export default DescribePanel;
