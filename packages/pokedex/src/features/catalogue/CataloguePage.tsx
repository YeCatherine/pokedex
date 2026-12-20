import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { answerProvenance } from '@pokedex/core';
import { Button, PageState } from '../../Components/UI/kit';
import { CATALOGUE_AVAILABLE, GRAPHQL_URL } from '../../config';
import { apiBase, catalogueInfo, CatalogueError, readText, uploadCatalogue, UploadRequest } from './api';
import MappingEditor from './MappingEditor';
import { bytes, catalogueChips, formatOf, hitDetails, matchAnchor, MAX_FILE_BYTES } from './model';
import RowErrors from './RowErrors';
import type { CatalogueInfo, CatalogueMapping, CatalogueSearch } from './types';
import { useCatalogueAsk } from './useCatalogueAsk';
import './catalogue.css';

const SAMPLE_NAME = 'outdoor-gear';
/** Questions for the invented sample shop; another file gets none. */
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
  | { status: 'error'; message: string };

const loadSample = async (): Promise<string> =>
  (await import('../../../../../services/search/data/samples/outdoor-gear.csv?raw')).default;

/** The checked answer, its provenance and the matches it rests on (links to them below). */
const Answer: React.FC<{ result: CatalogueSearch }> = ({ result }) => {
  const answer = result.answer!;
  const byName = new Map(result.hits.map((h) => [h.name, h.id]));
  return (
    <section className="ask-answer" aria-labelledby="catalogue-answer-title">
      <h2 id="catalogue-answer-title">Answer</h2>
      <p className="ask-answer__text">{answer.text}</p>
      <p className="ask-answer__meta">{answerProvenance(answer, result.answerStatus)}</p>
      {answer.cited.length > 0 && (
        <p className="ask-answer__sources">
          Sources:{' '}
          {answer.cited.map((name, i) => (
            <React.Fragment key={name}>
              {i > 0 && ', '}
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
    setUpload({ status: 'busy', what: 'Loading the catalogue…' });
    catalogueInfo(base, id, controller.signal)
      .then((info) => setUpload({ status: 'done', info }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setUpload({ status: 'error', message: (error as Error).message });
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
        <PageState
          title="Your data needs the Pokédex service"
          description="Uploading a catalogue needs the API adapter and the search service."
        />
      </div>
    );
  }

  const send = async (request: UploadRequest) => {
    setUpload({ status: 'busy', what: `Reading ${request.name}…` });
    try {
      const info = await uploadCatalogue(base, request);
      setFile(request);
      setUpload({ status: 'done', info });
      setParams(new URLSearchParams({ c: info.id }));
      setFocusSummary(true);
    } catch (error) {
      setUpload({
        status: 'error',
        message: error instanceof CatalogueError ? error.message : 'The upload failed. Try again.'
      });
    }
  };

  const chooseFile = async (event: React.FormEvent) => {
    event.preventDefault();
    const chosen = fileInput.current?.files?.[0];
    if (!chosen) {
      setUpload({ status: 'error', message: 'Choose a CSV or JSON file first.' });
      fileInput.current?.focus();
      return;
    }
    if (chosen.size > MAX_FILE_BYTES) {
      setUpload({
        status: 'error',
        message: `The file is ${bytes(chosen.size)}; the limit is ${bytes(MAX_FILE_BYTES)}.`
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
  if (state.status === 'loading') status = 'Searching…';
  if (result) status = count ? `${count} ${count === 1 ? 'match' : 'matches'} for “${q}”` : `Nothing matches “${q}”`;
  if (result && streaming) status += '. Writing the answer…';
  else if (result?.answer) status += '. Answer ready.';
  else if (noAnswer && count) status += '. No written answer this time.';
  const chips = result ? catalogueChips(result.filter) : [];

  return (
    <div className="page catalogue-page">
      <div className="page-heading">
        <h1>Your data</h1>
      </div>
      <p className="catalogue-intro">
        Upload a catalogue of anything (products, places, documents) as CSV or JSON and ask it questions. The same
        search, filters and checked answers as Ask, on your rows. Up to {bytes(MAX_FILE_BYTES)} and 5,000 rows; the
        server keeps it in memory only.
      </p>

      <form className="catalogue-upload" onSubmit={chooseFile} aria-labelledby="catalogue-upload-title">
        <h2 id="catalogue-upload-title" className="visually-hidden">
          Upload
        </h2>
        <label htmlFor="catalogue-file">CSV or JSON file</label>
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
            Upload
          </Button>
          <Button variant="secondary" onPress={useSample} disabled={upload.status === 'busy'}>
            Try the sample shop
          </Button>
        </div>
        <p id="catalogue-file-hint" className="catalogue-muted">
          One row per item, with a header row (CSV) or a list of objects (JSON). A name column is needed; an id column
          is used when there is one.
        </p>
      </form>

      <p className="ask-status" role="status" aria-live="polite">
        {status}
      </p>
      {upload.status === 'error' && (
        <p className="notice notice--warning" role="alert">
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
              {info.rows.toLocaleString('en')} {info.rows === 1 ? 'row' : 'rows'}, {info.items.toLocaleString('en')}{' '}
              searchable
              {info.errorCount > 0
                ? `, ${info.errorCount} ${info.errorCount === 1 ? 'problem' : 'problems'} (listed below).`
                : ', no problems.'}
            </p>
          </section>

          <form role="search" className="ask-form" onSubmit={ask}>
            <label htmlFor="catalogue-q">Question about {info.name}</label>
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
                Ask
              </button>
            </div>
            {info.name === SAMPLE_NAME && (
              <p id="catalogue-q-hint" className="ask-form__hint">
                Try:{' '}
                {SAMPLE_QUESTIONS.map((example, i) => (
                  <React.Fragment key={example}>
                    {i > 0 && ', '}
                    <a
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
              <span id="catalogue-understood-label">Understood as:</span>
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
              <h2 id="catalogue-answer-title">Answer</h2>
              <p className="ask-answer__text">
                {state.draft || 'Writing the answer…'}
                <span className="ask-answer__caret" aria-hidden="true" />
              </p>
              <p className="ask-answer__meta">Draft. It is checked against your rows when it is finished.</p>
              <Button variant="secondary" size="sm" onPress={stop}>
                Stop
              </Button>
            </section>
          )}
          {stopped && (
            <p ref={note} tabIndex={-1} className="ask-answer__note">
              Answer stopped. The matches below are complete.
            </p>
          )}
          {noAnswer && count > 0 && (
            <p className="ask-answer__note">
              The answer could not be written this time. The matches below are complete.
            </p>
          )}
          {replaced && (
            <p className="ask-answer__note">
              The model's draft did not match your rows, so this answer is built from the rows themselves.
            </p>
          )}
          {!streaming && result?.answer && <Answer result={result} />}
          {result && count > 0 && (
            <ol className="ask-results catalogue-results" aria-label="Matches">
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
