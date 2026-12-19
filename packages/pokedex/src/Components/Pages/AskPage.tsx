import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ASK_AVAILABLE } from '../../config';
import useAsk, { AskAnswer } from '../../Hooks/useAsk';
import { PageState } from '../UI/kit';

const EXAMPLES = [
  'fast water creatures',
  'what does ripplet evolve into',
  'a move that strikes from the shadows',
  'glimerfin'
];

/** "How the question was understood", in plain words. */
export const describeFilter = (f: AskAnswer['filter']): string[] => {
  const out: string[] = [];
  if (f.types.length) out.push(`type: ${f.types.join(' and ')}`);
  for (const s of f.minStats) out.push(`${s.name} at least ${s.value}`);
  if (f.sortBy) out.push(`highest ${f.sortBy} first`);
  if (f.move) out.push(`knows ${f.move}`);
  if (f.ability) out.push(`ability ${f.ability}`);
  if (f.evolvesFrom) out.push(`evolves from ${f.evolvesFrom}`);
  if (f.evolvesInto) out.push(`evolves into ${f.evolvesInto}`);
  if (f.evolvesWithItem) out.push('evolves with an item');
  if (f.names.length) out.push(`named ${f.names.join(', ')}`);
  return out;
};

/** Ask the Pokédex a question in your own words. */
const AskPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [draft, setDraft] = useState(q);
  const state = useAsk(q);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(q), [q]);

  if (!ASK_AVAILABLE) {
    return (
      <div className="page ask-page">
        <PageState
          title="Ask needs the Pokédex service"
          description="This build reads PokeAPI directly. Asking in your own words needs the API adapter and the search service."
        />
      </div>
    );
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (!next) {
      input.current?.focus();
      return;
    }
    setParams({ q: next });
  };

  const understood = state.status === 'done' ? describeFilter(state.answer.filter) : [];
  const count = state.status === 'done' ? state.answer.hits.length : 0;
  let status = '';
  if (state.status === 'loading') status = 'Searching…';
  if (state.status === 'done')
    status = count ? `${count} ${count === 1 ? 'match' : 'matches'} for “${q}”` : `Nothing matches “${q}”`;

  return (
    <div className="page ask-page">
      <div className="page-heading">
        <h1>Ask the Pokédex</h1>
      </div>
      <form role="search" className="ask-form" onSubmit={submit}>
        <label htmlFor="ask-q">Question</label>
        <div className="ask-form__row">
          <input
            id="ask-q"
            ref={input}
            type="search"
            name="q"
            value={draft}
            maxLength={200}
            autoComplete="off"
            aria-describedby="ask-hint"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="forma-button">
            Ask
          </button>
        </div>
        <p id="ask-hint" className="ask-form__hint">
          Try:{' '}
          {EXAMPLES.map((example, i) => (
            <React.Fragment key={example}>
              {i > 0 && ', '}
              <Link to={`?q=${encodeURIComponent(example)}`}>{example}</Link>
            </React.Fragment>
          ))}
        </p>
      </form>
      <p className="ask-status" role="status" aria-live="polite">
        {status}
      </p>
      {state.status === 'error' && (
        <p className="notice notice--warning" role="alert">
          {state.message}
        </p>
      )}
      {understood.length > 0 && <p className="ask-understood">Understood as: {understood.join(' · ')}</p>}
      {state.status === 'done' && count > 0 && (
        <ol className="ask-results" aria-label="Matches">
          {state.answer.hits.map((hit) => (
            <li key={hit.name}>
              <Link to={`/pokemon/${hit.name}`}>{hit.name}</Link>
              {hit.why.length > 0 && <span className="ask-results__why"> — {hit.why.join(', ')}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

export default AskPage;
