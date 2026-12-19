import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import useUrlDraft from '../../Hooks/useUrlDraft';
import { ASK_AVAILABLE, DESKTOP, SPRITE_BASE_URL } from '../../config';
import useAsk, { AskAnswer } from '../../Hooks/useAsk';
import { Button, PageState } from '../UI/kit';
import { clearRefine, readRefine, Refine, STATS, toFilterInput, writeRefine } from '../../features/ask/refine';

const EXAMPLES = [
  'fastest water creature',
  'fast water creatures',
  'what does ripplet evolve into',
  'a move that strikes from the shadows',
  'glimerfin'
];

type Filter = AskAnswer['filter'];

/** "How the question was understood", in plain words. */
export const describeFilter = (f: Filter): string[] => filterChips(f).map((chip) => chip.label);

interface Chip {
  label: string;
  /** The edit that removes this part, when the person can edit it. */
  remove?: Refine;
}

/** The understood filter as chips; each editable part knows how to remove itself. */
export const filterChips = (f: Filter): Chip[] => {
  const out: Chip[] = [];
  if (f.types.length) out.push({ label: `type: ${f.types.join(' and ')}`, remove: { types: [] } });
  for (const s of f.minStats)
    out.push({
      label: `${s.name} at least ${s.value}`,
      remove: { minStats: f.minStats.filter((other) => other.name !== s.name) }
    });
  if (f.sortBy) out.push({ label: `highest ${f.sortBy} first`, remove: { sortBy: null } });
  if (f.move) out.push({ label: `knows ${f.move}` });
  if (f.ability) out.push({ label: `ability ${f.ability}` });
  if (f.evolvesFrom) out.push({ label: `evolves from ${f.evolvesFrom}` });
  if (f.evolvesInto) out.push({ label: `evolves into ${f.evolvesInto}` });
  if (f.evolvesWithItem) out.push({ label: 'evolves with an item', remove: { evolvesWithItem: false } });
  if (f.names.length) out.push({ label: `named ${f.names.join(', ')}` });
  return out;
};

/** Small picture for a hit; a neutral dot when there is none or it fails. */
const HitIcon: React.FC<{ id: number | null }> = ({ id }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [id]);
  if (id == null || failed) return <span className="ask-hit__dot" aria-hidden="true" />;
  return (
    <img
      className="ask-hit__img"
      src={`${SPRITE_BASE_URL}/${id}.png`}
      alt=""
      width={40}
      height={40}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
};

/** The grounded answer: what it says, which creatures it rests on, and who wrote it. */
const AnswerPanel: React.FC<{ answer: NonNullable<AskAnswer['answer']>; status: string }> = ({ answer, status }) => (
  <section className="ask-answer" aria-labelledby="ask-answer-title">
    <h2 id="ask-answer-title">Answer</h2>
    <p className="ask-answer__text">{answer.text}</p>
    <p className="ask-answer__meta">
      {answer.source === 'model'
        ? `Written by a local model (${answer.model ?? 'unknown'}) and checked against the catalogue.`
        : status === 'ok'
          ? 'Built from the catalogue facts of the matches.'
          : 'Built from the catalogue facts: the local model’s answer did not pass the check.'}
    </p>
    {answer.cited.length > 0 && (
      <p className="ask-answer__sources">
        Sources:{' '}
        {answer.cited.map((name, i) => (
          <React.Fragment key={name}>
            {i > 0 && ', '}
            <Link to={`/pokemon/${name}`}>{name}</Link>
          </React.Fragment>
        ))}
      </p>
    )}
  </section>
);

/** Edit the understood filter: type, a minimum stat, sort order, item evolutions. */
const RefinePanel: React.FC<{
  filter: Filter;
  types: string[];
  onApply: (r: Refine) => void;
  onReset?: () => void;
}> = ({ filter, types, onApply, onReset }) => {
  const first = filter.minStats[0];
  const apply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const type = String(form.get('type') ?? '');
    const stat = String(form.get('stat') ?? '');
    const value = Number(form.get('value') ?? 0);
    const sort = String(form.get('sort') ?? '');
    onApply({
      types: type ? [type] : [],
      minStats: stat && value > 0 ? [{ name: stat, value: Math.min(999, Math.round(value)) }] : [],
      sortBy: sort || null,
      evolvesWithItem: form.get('item') === 'on'
    });
  };
  const options = Array.from(new Set([...filter.types, ...types])).sort();
  return (
    <details className="ask-refine">
      <summary>Refine the filter</summary>
      <form className="ask-refine__form" onSubmit={apply} key={JSON.stringify(filter)}>
        <label>
          Type
          <select name="type" defaultValue={filter.types[0] ?? ''}>
            <option value="">Any type</option>
            {options.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Minimum stat
          <select name="stat" defaultValue={first?.name ?? ''}>
            <option value="">None</option>
            {STATS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          At least
          <input name="value" type="number" inputMode="numeric" min={1} max={999} defaultValue={first?.value ?? ''} />
        </label>
        <label>
          Sort by
          <select name="sort" defaultValue={filter.sortBy ?? ''}>
            <option value="">Best match</option>
            {STATS.map((s) => (
              <option key={s} value={s}>
                highest {s}
              </option>
            ))}
          </select>
        </label>
        <label className="ask-refine__check">
          <input name="item" type="checkbox" defaultChecked={filter.evolvesWithItem} />
          Evolves with an item
        </label>
        <div className="ask-refine__actions">
          <Button variant="primary" type="submit">
            Apply
          </Button>
          {onReset && (
            <Button variant="secondary" onPress={onReset}>
              Back to the question
            </Button>
          )}
        </div>
      </form>
    </details>
  );
};

/** Ask the Pokédex a question in your own words, then refine what it understood. */
const AskPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const refine = readRefine(params);
  const [draft, setDraft] = useUrlDraft(q);
  const state = useAsk(q, toFilterInput(refine));
  const input = useRef<HTMLInputElement>(null);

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
    setParams(clearRefine(new URLSearchParams({ q: next })));
  };
  const edit = (change: Refine) => setParams(writeRefine(params, change));
  const refined = Object.keys(refine).length > 0;

  const answer = state.status === 'done' ? state.answer : null;
  const chips = answer ? filterChips(answer.filter) : [];
  const count = answer?.hits.length ?? 0;
  let status = '';
  if (state.status === 'loading') status = 'Searching…';
  if (answer) status = count ? `${count} ${count === 1 ? 'match' : 'matches'} for “${q}”` : `Nothing matches “${q}”`;
  // Editing needs the service; the desktop engine answers the question as asked.
  const editable = !DESKTOP;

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
      {chips.length > 0 && (
        <div className="ask-understood">
          <span id="ask-understood-label">Understood as:</span>
          <ul className="ask-chips" aria-labelledby="ask-understood-label">
            {chips.map((chip) => (
              <li key={chip.label} className="ask-chip">
                <span>{chip.label}</span>
                {editable && chip.remove && (
                  <button
                    type="button"
                    className="ask-chip__remove"
                    aria-label={`Remove filter: ${chip.label}`}
                    onClick={() => edit(chip.remove!)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {answer && editable && answer.facets.length > 0 && (
        <div className="ask-facets" role="group" aria-label="Narrow by type">
          {answer.facets.map((facet) => {
            const on = answer.filter.types.length === 1 && answer.filter.types[0] === facet.type;
            return (
              <button
                key={facet.type}
                type="button"
                className="ask-facet"
                aria-pressed={on}
                onClick={() => edit({ types: on ? [] : [facet.type] })}
              >
                {facet.type} <span className="ask-facet__count">{facet.count}</span>
              </button>
            );
          })}
        </div>
      )}
      {answer && editable && (
        <RefinePanel
          filter={answer.filter}
          types={answer.facets.map((f) => f.type)}
          onApply={edit}
          onReset={refined ? () => setParams(clearRefine(params)) : undefined}
        />
      )}
      {answer?.answer && <AnswerPanel answer={answer.answer} status={answer.answerStatus} />}
      {answer && count > 0 && (
        <ol className="ask-results" aria-label="Matches">
          {answer.hits.map((hit) => (
            <li key={hit.name} className="ask-hit">
              <HitIcon id={hit.id ?? null} />
              <span className="ask-hit__body">
                <Link to={`/pokemon/${hit.name}`}>{hit.name}</Link>
                {hit.why.length > 0 && <span className="ask-results__why">{hit.why.join(', ')}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

export default AskPage;
