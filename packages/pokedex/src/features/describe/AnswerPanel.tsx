import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../Components/UI/kit';
import { useI18n, type MessageKey } from '../../i18n';
import type { AnswerState } from './useDescribeAnswer';

/** Why there is no written answer, for the statuses the server reports. */
const STATUS_KEY: Record<string, MessageKey> = {
  off: 'describe.answer.off',
  ungrounded: 'describe.answer.ungrounded',
  malformed: 'describe.answer.malformed',
  timeout: 'describe.answer.timeout',
  unavailable: 'describe.answer.unavailable'
};

/** Renders cited names as links; the rest of the answer stays plain text. */
const withLinks = (text: string, cited: string[]) => {
  if (!cited.length) return text;
  const words = cited.map((c) => c.replace(/-/g, '[- ]'));
  const pattern = new RegExp(`\\b(${words.join('|')})\\b`, 'gi');
  const out: React.ReactNode[] = [];
  let last = 0;
  text.replace(pattern, (match, _g, offset: number) => {
    out.push(text.slice(last, offset));
    const name = cited.find((c) => c.replace(/-/g, ' ') === match.toLowerCase().replace(/-/g, ' ')) ?? match;
    out.push(
      <Link key={offset} to={`/pokemon/${name}`}>
        {match}
      </Link>
    );
    last = offset + match.length;
    return match;
  });
  out.push(text.slice(last));
  return out;
};

/** "Ask for a written answer": the server-side RAG tier, grounded in the server's matches. */
const AnswerPanel: React.FC<{ state: AnswerState; onRequest: () => void }> = ({ state, onRequest }) => {
  const { t, formatNumber } = useI18n();
  return (
    <section className="answer-panel" aria-labelledby="answer-panel-title" aria-busy={state.status === 'loading'}>
      <h2 id="answer-panel-title" className="answer-panel__title">
        {t('describe.answer.title')}
      </h2>
      {state.status === 'idle' && (
        <>
          <p>{t('describe.answer.intro')}</p>
          <Button variant="secondary" onPress={onRequest}>
            {t('describe.answer.get')}
          </Button>
        </>
      )}
      {state.status === 'loading' && <p>{t('describe.answer.asking')}</p>}
      {state.status === 'error' && <p role="alert">{t(state.key)}</p>}
      {state.status === 'done' && state.result.answer && (
        <>
          {/* The model writes English. */}
          <p className="answer-panel__text" lang="en">
            {withLinks(state.result.answer.text, state.result.answer.cited)}
          </p>
          <p className="answer-panel__meta">
            {t('describe.answer.meta', {
              cited: state.result.answer.cited.join(t('answer.list')),
              model: state.result.answer.model,
              ms: formatNumber(Math.round(state.result.answer.latencyMs)),
              input: state.result.answer.inputTokens,
              output: state.result.answer.outputTokens
            })}
          </p>
        </>
      )}
      {state.status === 'done' && !state.result.answer && (
        <p>{t(STATUS_KEY[state.result.answerStatus] ?? 'describe.answer.none')}</p>
      )}
      {state.status === 'done' && (
        <details className="answer-panel__hits">
          <summary>{t('describe.answer.serverMatches', { count: state.result.hits.length })}</summary>
          <ol>
            {state.result.hits.map((hit) => (
              <li key={hit.name}>
                <Link to={`/pokemon/${hit.name}`}>{hit.name}</Link>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
};

export default AnswerPanel;
