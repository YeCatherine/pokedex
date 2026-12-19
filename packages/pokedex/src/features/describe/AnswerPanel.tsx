import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../Components/UI/kit';
import type { AnswerState } from './useDescribeAnswer';

const STATUS_TEXT: Record<string, string> = {
  off: 'This server has no answer model configured. The matches below still come from the server.',
  ungrounded:
    "The model's answer named a creature it was not shown, so it was not displayed. The matches are still listed.",
  malformed: 'The model answered in a form this page cannot read. The matches are still listed.',
  timeout: 'The answer model took too long. The matches are still listed.',
  unavailable: 'The answer model is not reachable right now. The matches are still listed.'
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
const AnswerPanel: React.FC<{ state: AnswerState; onRequest: () => void }> = ({ state, onRequest }) => (
  <section className="answer-panel" aria-labelledby="answer-panel-title" aria-busy={state.status === 'loading'}>
    <h2 id="answer-panel-title" className="answer-panel__title">
      Written answer
    </h2>
    {state.status === 'idle' && (
      <>
        <p>A small language model on the server reads the best matches and answers in a sentence or two.</p>
        <Button variant="secondary" onPress={onRequest}>
          Get a written answer
        </Button>
      </>
    )}
    {state.status === 'loading' && <p>Asking the model…</p>}
    {state.status === 'error' && <p role="alert">{state.message}</p>}
    {state.status === 'done' && state.result.answer && (
      <>
        <p className="answer-panel__text">{withLinks(state.result.answer.text, state.result.answer.cited)}</p>
        <p className="answer-panel__meta">
          Cites only matches it was shown: {state.result.answer.cited.join(', ')} · {state.result.answer.model} ·{' '}
          {Math.round(state.result.answer.latencyMs)} ms · {state.result.answer.inputTokens}+
          {state.result.answer.outputTokens} tokens
        </p>
      </>
    )}
    {state.status === 'done' && !state.result.answer && (
      <p>{STATUS_TEXT[state.result.answerStatus] ?? 'No written answer this time.'}</p>
    )}
    {state.status === 'done' && (
      <details className="answer-panel__hits">
        <summary>Server matches ({state.result.hits.length})</summary>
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

export default AnswerPanel;
