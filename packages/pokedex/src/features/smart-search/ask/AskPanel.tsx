import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { DESKTOP, SPRITE_BASE_URL } from '../../../config';
import useAsk, { ASK_STREAMS, AskAnswer, useAskStream } from '../../../Hooks/useAsk';
import { Button } from '../../../Components/UI/kit';
import { clearRefine, readRefine, Refine, STATS, toFilterInput, writeRefine } from '../../ask/refine';
import { askChips, provenance, valueNames, type ValueNames } from '../../ask/answerWords';
import { useI18n, useT } from '../../../i18n';

type Filter = AskAnswer['filter'];

const noop = () => undefined;
/** Desktop answers in-process in one go; there is nothing to stop. */
function useAskOnce(q: string, filter: ReturnType<typeof toFilterInput>) {
  return { state: useAsk(q, filter), stop: noop };
}
const useAskForPage = ASK_STREAMS ? useAskStream : useAskOnce;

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
const AnswerPanel: React.FC<{ answer: NonNullable<AskAnswer['answer']>; status: string }> = ({ answer, status }) => {
  const t = useT();
  return (
    <section className="ask-answer" aria-labelledby="ask-answer-title">
      <h2 id="ask-answer-title">{t('answer.title')}</h2>
      {/* The model writes English. */}
      <p className="ask-answer__text" lang="en">
        {answer.text}
      </p>
      <p className="ask-answer__meta">{provenance(answer, status, t)}</p>
      {answer.cited.length > 0 && (
        <p className="ask-answer__sources">
          {t('answer.sources')}{' '}
          {answer.cited.map((name, i) => (
            <React.Fragment key={name}>
              {i > 0 && t('answer.list')}
              <Link to={`/pokemon/${name}`}>{name}</Link>
            </React.Fragment>
          ))}
        </p>
      )}
    </section>
  );
};

/** Edit the understood filter: type, a minimum stat, sort order, item evolutions. */
const RefinePanel: React.FC<{
  filter: Filter;
  types: string[];
  onApply: (r: Refine) => void;
  onReset?: () => void;
  names: ValueNames;
}> = ({ filter, types, onApply, onReset, names }) => {
  const t = useT();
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
      <summary>{t('ask.refine')}</summary>
      <form className="ask-refine__form" onSubmit={apply} key={JSON.stringify(filter)}>
        <label>
          {t('ask.refine.type')}
          <select name="type" defaultValue={filter.types[0] ?? ''}>
            <option value="">{t('ask.refine.anyType')}</option>
            {options.map((type) => (
              <option key={type} value={type}>
                {names.type(type)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('ask.refine.minStat')}
          <select name="stat" defaultValue={first?.name ?? ''}>
            <option value="">{t('ask.refine.none')}</option>
            {STATS.map((s) => (
              <option key={s} value={s}>
                {names.stat(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('ask.refine.atLeast')}
          <input name="value" type="number" inputMode="numeric" min={1} max={999} defaultValue={first?.value ?? ''} />
        </label>
        <label>
          {t('ask.refine.sortBy')}
          <select name="sort" defaultValue={filter.sortBy ?? ''}>
            <option value="">{t('sort.relevance')}</option>
            {STATS.map((s) => (
              <option key={s} value={s}>
                {t('ask.refine.highest', { stat: names.stat(s) })}
              </option>
            ))}
          </select>
        </label>
        <label className="ask-refine__check">
          <input name="item" type="checkbox" defaultChecked={filter.evolvesWithItem} />
          {t('ask.refine.item')}
        </label>
        <div className="ask-refine__actions">
          <Button variant="primary" type="submit">
            {t('ask.refine.apply')}
          </Button>
          {onReset && (
            <Button variant="secondary" onPress={onReset}>
              {t('ask.refine.reset')}
            </Button>
          )}
        </div>
      </form>
    </details>
  );
};

export type ParamsBinding = {
  params: URLSearchParams;
  /** The URL's search parameters on /ask, the popup's own state elsewhere. */
  setParams: (next: URLSearchParams) => void;
};

/**
 * Ask's results in the Smart search popup: what the question was understood
 * as (editable), the grounded answer as it streams (with Stop), and the
 * matches. The question itself is typed in the popup's one input.
 */
const AskPanel: React.FC<ParamsBinding> = ({ params, setParams }) => {
  const { t, plural, language } = useI18n();
  const names = valueNames(t, language);
  const q = params.get('q') ?? '';
  const refine = readRefine(params);
  const { state, stop } = useAskForPage(q, toFilterInput(refine));
  const streaming = state.status === 'done' && Boolean(state.streaming);
  const stopped = state.status === 'done' && Boolean(state.stopped);
  const replaced = state.status === 'done' && Boolean(state.replaced);
  // The stream ended without a written answer (the model was too slow or failed).
  const noAnswer =
    ASK_STREAMS && state.status === 'done' && !streaming && !stopped && state.answer.answerStatus === 'unavailable';
  const note = useRef<HTMLParagraphElement>(null);
  // The Stop button goes away when pressed: keep keyboard focus on the result.
  useEffect(() => {
    if (stopped) note.current?.focus();
  }, [stopped]);

  const edit = (change: Refine) => setParams(writeRefine(params, change));
  const refined = Object.keys(refine).length > 0;

  const answer = state.status === 'done' ? state.answer : null;
  const chips = answer ? askChips(answer.filter, t, names) : [];
  const count = answer?.hits.length ?? 0;
  let status = '';
  if (state.status === 'loading') status = t('search.searching');
  if (answer) status = count ? plural('search.matches', count, { q }) : t('search.nothing', { q });
  if (answer && streaming) status = t('ask.status.writing', { status });
  else if (answer?.answer && ASK_STREAMS) status = t('ask.status.ready', { status });
  else if (noAnswer && count) status = t('ask.status.noAnswer', { status });
  // Editing needs the service; the desktop engine answers the question as asked.
  const editable = !DESKTOP;

  return (
    <div className="ask-page smart-panel__body">
      <p className="ask-status" role="status" aria-live="polite">
        {status}
      </p>
      {state.status === 'error' && (
        <p className="notice notice--warning" role="alert">
          {t(state.key)}
        </p>
      )}
      {chips.length > 0 && (
        <div className="ask-understood">
          <span id="ask-understood-label">{t('answer.understoodAs')}</span>
          <ul className="ask-chips" aria-labelledby="ask-understood-label">
            {chips.map((chip) => (
              <li key={chip.label} className="ask-chip">
                <span>{chip.label}</span>
                {editable && chip.remove && (
                  <button
                    type="button"
                    className="ask-chip__remove"
                    aria-label={t('ask.removeFilter', { label: chip.label })}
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
        <div className="ask-facets" role="group" aria-label={t('ask.narrow')}>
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
                {names.type(facet.type)} <span className="ask-facet__count">{facet.count}</span>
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
          names={names}
        />
      )}
      {streaming && state.status === 'done' && (
        <section className="ask-answer ask-answer--draft" aria-labelledby="ask-answer-title" aria-busy="true">
          <h2 id="ask-answer-title">{t('answer.title')}</h2>
          <p className="ask-answer__text" lang={state.draft ? 'en' : undefined}>
            {state.draft || t('answer.writing')}
            <span className="ask-answer__caret" aria-hidden="true" />
          </p>
          <p className="ask-answer__meta">{t('ask.draftNote')}</p>
          <Button variant="secondary" size="sm" onPress={stop}>
            {t('answer.stop')}
          </Button>
        </section>
      )}
      {stopped && (
        <p ref={note} tabIndex={-1} className="ask-answer__note">
          {t('ask.stopped')}
        </p>
      )}
      {noAnswer && count > 0 && <p className="ask-answer__note">{t('ask.noAnswer')}</p>}
      {replaced && <p className="ask-answer__note">{t('ask.replaced')}</p>}
      {!streaming && answer?.answer && <AnswerPanel answer={answer.answer} status={answer.answerStatus} />}
      {answer && count > 0 && (
        <ol className="ask-results" aria-label={t('search.matchesLabel')}>
          {answer.hits.map((hit) => (
            <li key={hit.name} className="ask-hit">
              <HitIcon id={hit.id ?? null} />
              <span className="ask-hit__body">
                <Link to={`/pokemon/${hit.name}`}>{hit.name}</Link>
                {/* The search service's reasons, in English. */}
                {hit.why.length > 0 && (
                  <span className="ask-results__why" lang="en">
                    {hit.why.join(', ')}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

export default AskPanel;
