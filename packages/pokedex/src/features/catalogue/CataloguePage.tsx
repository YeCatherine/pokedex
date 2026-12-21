import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, PageState } from '../../Components/UI/kit';
import { CATALOGUE_AVAILABLE, GRAPHQL_URL } from '../../config';
import { useI18n, useT } from '../../i18n';
import {
  apiBase,
  catalogueErrorText,
  catalogueInfo,
  CatalogueError,
  readText,
  uploadCatalogue,
  UploadRequest
} from './api';
import MappingEditor from './MappingEditor';
import { bytes, catalogueChips, formatOf, hitDetails, matchAnchor, MAX_FILE_BYTES, provenance } from './model';
import RowErrors from './RowErrors';
import type { CatalogueInfo, CatalogueMapping, CatalogueSearch } from './types';
import { useCatalogueAsk } from './useCatalogueAsk';
import './catalogue.css';

const SAMPLE_NAME = 'outdoor-gear';
/** Questions for the invented sample shop (its rows are English, so are they); another file gets none. */
const SAMPLE_QUESTIONS = [
  'tents under 200',
  'cheapest sleeping bag',
  'waterproof jackets',
  'something to make stream water safe to drink'
];

type Upload =
  | { status: 'idle' }
  | { status: 'busy'; what: string }
  | { status: 'done'; info: CatalogueInfo }
  /** english: the server's own words, not the chosen language. */
  | { status: 'error'; message: string; english?: boolean };

const loadSample = async (): Promise<string> =>
  (await import('../../../../../services/search/data/samples/outdoor-gear.csv?raw')).default;

/** The checked answer, its provenance and the matches it rests on (links to them below). */
const Answer: React.FC<{ result: CatalogueSearch }> = ({ result }) => {
  const t = useT();
  const answer = result.answer!;
  const byName = new Map(result.hits.map((h) => [h.name, h.id]));
  return (
    <section className="ask-answer" aria-labelledby="catalogue-answer-title">
      <h2 id="catalogue-answer-title">{t('answer.title')}</h2>
      <p className="ask-answer__text" lang="en">
        {answer.text}
      </p>
      <p className="ask-answer__meta">{provenance(answer, result.answerStatus, t)}</p>
      {answer.cited.length > 0 && (
        <p className="ask-answer__sources">
          {t('answer.sources')}{' '}
          {answer.cited.map((name, i) => (
            <React.Fragment key={name}>
              {i > 0 && t('answer.list')}
              {byName.has(name) ? <a href={`#${matchAnchor(byName.get(name)!)}`}>{name}</a> : name}
            </React.Fragment>
          ))}
        </p>
      )}
    </section>
  );
};

/**
 * Your data: upload any CSV or JSON of items, check how its columns were
 * read and which rows had problems, then ask it questions with the same
 * search, filters, grounded answers and streaming as Ask. The catalogue id
 * and the question live in the URL; the server keeps the index in memory.
 */
const CataloguePage: React.FC = () => {
  const i18n = useI18n();
  const { t, plural, formatNumber } = i18n;
  const [params, setParams] = useSearchParams();
  const id = params.get('c') ?? '';
  const q = params.get('q') ?? '';
  const base = apiBase(GRAPHQL_URL);
  const [upload, setUpload] = useState<Upload>({ status: 'idle' });
  /** The file as sent, so the mapping can be changed without choosing it again. */
  const [file, setFile] = useState<UploadRequest | null>(null);
  const [draft, setDraft] = useState(q);
  const summary = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const questionInput = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLParagraphElement>(null);
  const [focusSummary, setFocusSummary] = useState(false);
  const { state, stop } = useCatalogueAsk(base, upload.status === 'done' ? id : '', q);

  useEffect(() => setDraft(q), [q]);
  // A link or a reload: the catalogue is on the server, fetch its summary.
  useEffect(() => {
    if (!CATALOGUE_AVAILABLE || !id || (upload.status === 'done' && upload.info.id === id)) return undefined;
    const controller = new AbortController();
    setUpload({ status: 'busy', what: t('catalogue.loading') });
    catalogueInfo(base, id, controller.signal)
      .then((info) => setUpload({ status: 'done', info }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof CatalogueError) {
          const { text, english } = catalogueErrorText(error, t);
          setUpload({ status: 'error', message: text, english });
        } else setUpload({ status: 'error', message: t('catalogue.uploadFailed') });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, id]);
  useEffect(() => {
    if (focusSummary && upload.status === 'done') {
      summary.current?.focus();
      setFocusSummary(false);
    }
  }, [focusSummary, upload]);
  const stopped = state.status === 'done' && state.stopped;
  useEffect(() => {
    if (stopped) note.current?.focus();
  }, [stopped]);

  if (!CATALOGUE_AVAILABLE) {
    return (
      <div className="page catalogue-page">
        <PageState title={t('catalogue.unavailable.title')} description={t('catalogue.unavailable.body')} />
      </div>
    );
  }

  const send = async (request: UploadRequest) => {
    setUpload({ status: 'busy', what: t('catalogue.reading', { name: request.name }) });
    try {
      const info = await uploadCatalogue(base, request);
      setFile(request);
      setUpload({ status: 'done', info });
      setParams(new URLSearchParams({ c: info.id }));
      setFocusSummary(true);
    } catch (error) {
      if (error instanceof CatalogueError) {
        const { text, english } = catalogueErrorText(error, t);
        setUpload({ status: 'error', message: text, english });
      } else setUpload({ status: 'error', message: t('catalogue.uploadFailed') });
    }
  };

  const chooseFile = async (event: React.FormEvent) => {
    event.preventDefault();
    const chosen = fileInput.current?.files?.[0];
    if (!chosen) {
      setUpload({ status: 'error', message: t('catalogue.chooseFile') });
      fileInput.current?.focus();
      return;
    }
    if (chosen.size > MAX_FILE_BYTES) {
      setUpload({
        status: 'error',
        message: t('catalogue.tooBig', { size: bytes(chosen.size, i18n), limit: bytes(MAX_FILE_BYTES, i18n) })
      });
      return;
    }
    const name = chosen.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'catalogue';
    await send({ name, content: await readText(chosen), format: formatOf(chosen.name) });
  };

  const useSample = async () => send({ name: SAMPLE_NAME, content: await loadSample(), format: 'csv' });
  const remap = (mapping: CatalogueMapping) => file && send({ ...file, mapping });

  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (!next) {
      questionInput.current?.focus();
      return;
    }
    setParams(new URLSearchParams({ c: id, q: next }));
  };

  const info = upload.status === 'done' ? upload.info : null;
  const result = state.status === 'done' ? state.result : null;
  const streaming = state.status === 'done' && state.streaming;
  const replaced = state.status === 'done' && state.replaced;
  const noAnswer = state.status === 'done' && !streaming && !stopped && result?.answerStatus === 'unavailable';
  const count = result?.hits.length ?? 0;
  let status = upload.status === 'busy' ? upload.what : '';
  if (state.status === 'loading') status = t('catalogue.searching');
  if (result) status = count ? plural('catalogue.matches', count, { q }) : t('catalogue.nothing', { q });
  if (result && streaming) status = t('catalogue.status.writing', { status });
  else if (result?.answer) status = t('catalogue.status.ready', { status });
  else if (noAnswer && count) status = t('catalogue.status.noAnswer', { status });
  const chips = result ? catalogueChips(result.filter, t) : [];

  return (
    <div className="page catalogue-page">
      <div className="page-heading">
        <h1>{t('nav.data')}</h1>
      </div>
      <p className="catalogue-intro">
        {t('catalogue.intro', { limit: bytes(MAX_FILE_BYTES, i18n), rows: formatNumber(5000) })}
      </p>

      <form className="catalogue-upload" onSubmit={chooseFile} aria-labelledby="catalogue-upload-title">
        <h2 id="catalogue-upload-title" className="visually-hidden">
          {t('catalogue.uploadTitle')}
        </h2>
        <label htmlFor="catalogue-file">{t('catalogue.fileLabel')}</label>
        <div className="catalogue-upload__row">
          <input
            id="catalogue-file"
            ref={fileInput}
            className="forma-input"
            type="file"
            accept=".csv,.json,text/csv,application/json"
            aria-describedby="catalogue-file-hint"
          />
          <Button variant="primary" type="submit" disabled={upload.status === 'busy'}>
            {t('catalogue.upload')}
          </Button>
          <Button variant="secondary" onPress={useSample} disabled={upload.status === 'busy'}>
            {t('catalogue.sample')}
          </Button>
        </div>
        <p id="catalogue-file-hint" className="catalogue-muted">
          {t('catalogue.fileHint')}
        </p>
      </form>

      <p className="ask-status" role="status" aria-live="polite">
        {status}
      </p>
      {upload.status === 'error' && (
        <p className="notice notice--warning" role="alert" lang={upload.english ? 'en' : undefined}>
          {upload.message}
        </p>
      )}

      {info && (
        <>
          <section className="catalogue-summary" aria-labelledby="catalogue-summary-title">
            <h2 id="catalogue-summary-title" ref={summary} tabIndex={-1}>
              {info.name}
            </h2>
            <p>
              {info.errorCount > 0
                ? t('catalogue.summary.problems', {
                    rows: plural('catalogue.rows', info.rows),
                    items: info.items,
                    problems: plural('catalogue.problems', info.errorCount)
                  })
                : t('catalogue.summary.clean', { rows: plural('catalogue.rows', info.rows), items: info.items })}
            </p>
          </section>

          <form role="search" className="ask-form" onSubmit={ask}>
            <label htmlFor="catalogue-q">{t('catalogue.question', { name: info.name })}</label>
            <div className="ask-form__row">
              <input
                id="catalogue-q"
                ref={questionInput}
                type="search"
                value={draft}
                maxLength={200}
                autoComplete="off"
                aria-describedby={info.name === SAMPLE_NAME ? 'catalogue-q-hint' : undefined}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="forma-button">
                {t('catalogue.ask')}
              </button>
            </div>
            {info.name === SAMPLE_NAME && (
              <p id="catalogue-q-hint" className="ask-form__hint">
                {t('catalogue.try')}{' '}
                {SAMPLE_QUESTIONS.map((example, i) => (
                  <React.Fragment key={example}>
                    {i > 0 && t('answer.list')}
                    <a
                      lang="en"
                      href={`?${new URLSearchParams({ c: id, q: example })}`}
                      onClick={(e) => {
                        e.preventDefault();
                        setParams(new URLSearchParams({ c: id, q: example }));
                      }}
                    >
                      {example}
                    </a>
                  </React.Fragment>
                ))}
              </p>
            )}
          </form>

          {state.status === 'error' && (
            <p className="notice notice--warning" role="alert">
              {state.message}
            </p>
          )}
          {chips.length > 0 && (
            <div className="ask-understood">
              <span id="catalogue-understood-label">{t('answer.understoodAs')}</span>
              <ul className="ask-chips" aria-labelledby="catalogue-understood-label">
                {chips.map((chip) => (
                  <li key={chip} className="ask-chip">
                    <span>{chip}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {state.status === 'done' && streaming && (
            <section className="ask-answer ask-answer--draft" aria-labelledby="catalogue-answer-title" aria-busy="true">
              <h2 id="catalogue-answer-title">{t('answer.title')}</h2>
              <p className="ask-answer__text" lang={state.draft ? 'en' : undefined}>
                {state.draft || t('answer.writing')}
                <span className="ask-answer__caret" aria-hidden="true" />
              </p>
              <p className="ask-answer__meta">{t('catalogue.draftNote')}</p>
              <Button variant="secondary" size="sm" onPress={stop}>
                {t('answer.stop')}
              </Button>
            </section>
          )}
          {stopped && (
            <p ref={note} tabIndex={-1} className="ask-answer__note">
              {t('catalogue.stopped')}
            </p>
          )}
          {noAnswer && count > 0 && <p className="ask-answer__note">{t('catalogue.noAnswer')}</p>}
          {replaced && <p className="ask-answer__note">{t('catalogue.replaced')}</p>}
          {!streaming && result?.answer && <Answer result={result} />}
          {result && count > 0 && (
            <ol className="ask-results catalogue-results" aria-label={t('catalogue.matchesLabel')}>
              {result.hits.map((hit) => (
                <li key={hit.id} id={matchAnchor(hit.id)} tabIndex={-1} className="ask-hit catalogue-hit">
                  <span className="ask-hit__body">
                    <span className="catalogue-hit__name">{hit.name}</span>
                    <span className="ask-results__why">{hitDetails(hit, info.mapping)}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}

          <MappingEditor info={info} canEdit={file !== null} busy={false} onApply={remap} />
          <RowErrors info={info} />
        </>
      )}
    </div>
  );
};

export default CataloguePage;
