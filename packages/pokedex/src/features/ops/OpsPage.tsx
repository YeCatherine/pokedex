import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, PageState, Skeleton } from '../../Components/UI/kit';
import { GRAPHQL_URL, OPS_AVAILABLE } from '../../config';
import { apiBase } from './api';
import {
  countRows,
  formatCount,
  formatMs,
  formatRate,
  formatUsd,
  health,
  Health,
  isEmpty,
  label,
  latencyRow,
  LatencyRow,
  NOT_MEASURED,
  plural
} from './model';
import type { OpsSummary } from './types';
import { REFRESH_MS, useOpsSummary } from './useOpsSummary';
import './ops.css';

const clock = (date: Date): string => date.toLocaleTimeString('en-GB', { hour12: false });

const TONE_LABEL: Record<Health['tone'], string> = {
  ok: 'OK',
  warning: 'Warning',
  critical: 'Problem',
  neutral: 'Note'
};

/** A shape per tone as well as a colour, so the status never rests on colour alone. */
const ToneIcon: React.FC<{ tone: Health['tone'] }> = ({ tone }) => (
  <svg className="ops-health__icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
    {tone === 'ok' && <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />}
    {tone === 'warning' && (
      <>
        <path d="M12 3l10 18H2z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M12 10v5M12 18v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    )}
    {tone === 'critical' && (
      <>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
        <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    )}
    {tone === 'neutral' && (
      <>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
        <path d="M12 11v6M12 7.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </>
    )}
  </svg>
);

/** On/off as a shape (a ticked or empty box), so the switch state is not colour alone. */
const SwitchMark: React.FC<{ on: boolean }> = ({ on }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="1.5" y="1.5" width="13" height="13" rx="3" stroke="currentColor" strokeWidth="1.5" />
    {on && <path d="M4.5 8.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
  </svg>
);

interface TileProps {
  id: string;
  title: string;
  value: string;
  detail: string;
}

/** A stat tile: the label names it, the value is text with its unit, the detail says what it counts. */
const Tile: React.FC<TileProps> = ({ id, title, value, detail }) => (
  <Card as="li" className="ops-tile" aria-labelledby={`ops-tile-${id}`}>
    <p className="ops-tile__label" id={`ops-tile-${id}`}>
      {title}
    </p>
    <p className={value === NOT_MEASURED ? 'ops-tile__value ops-tile__value--none' : 'ops-tile__value'}>{value}</p>
    <p className="ops-tile__detail">{detail}</p>
  </Card>
);

const LatencyTable: React.FC<{ id: string; title: string; firstColumn: string; rows: LatencyRow[] }> = ({
  id,
  title,
  firstColumn,
  rows
}) => (
  <section className="ops-section" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    <div className="ops-table-wrap" role="region" aria-labelledby={id} tabIndex={0}>
      <table className="ops-table" aria-labelledby={id}>
        <thead>
          <tr>
            <th scope="col">{firstColumn}</th>
            <th scope="col" className="ops-num">
              Requests
            </th>
            <th scope="col" className="ops-num">
              p50
            </th>
            <th scope="col" className="ops-num">
              p95
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td className="ops-num">{formatCount(row.count)}</td>
              <td className="ops-num">{row.p50}</td>
              <td className="ops-num">{row.p95}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

const CountTable: React.FC<{
  id: string;
  title: string;
  firstColumn: string;
  valueColumn: string;
  rows: Array<{ key: string; label: string; count: number | string }>;
  empty: string;
}> = ({ id, title, firstColumn, valueColumn, rows, empty }) => (
  <section className="ops-section" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    {rows.length === 0 ? (
      <p className="ops-muted">{empty}</p>
    ) : (
      <table className="ops-table" aria-labelledby={id}>
        <thead>
          <tr>
            <th scope="col">{firstColumn}</th>
            <th scope="col" className="ops-num">
              {valueColumn}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td className="ops-num">{typeof row.count === 'number' ? formatCount(row.count) : row.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </section>
);

const tiles = (data: OpsSummary): TileProps[] => {
  const s = data.search.summary;
  const api = data.api;
  const none =
    data.search.status === 'not-configured' ? 'search is off on this server' : 'search service not answering';
  const reads = api.cache.hits + api.cache.misses + api.cache.stale;
  return [
    {
      id: 'answer',
      title: 'Answer time, p95',
      value: formatMs(s?.latencyMs.total.p95 ?? null),
      detail: s ? `p50 ${formatMs(s.latencyMs.total.p50)}, ${plural(s.latencyMs.total.count, 'request')}` : none
    },
    {
      id: 'first',
      title: 'First words, p50',
      value: formatMs(s?.latencyMs.firstToken.p50 ?? null),
      detail: s ? `p95 ${formatMs(s.latencyMs.firstToken.p95)}, streamed model answers` : none
    },
    {
      id: 'fallback',
      title: 'Fallback to facts',
      value: formatRate(s?.answers.fallbackRate ?? null),
      detail: s
        ? s.answers.modelAsked
          ? `${formatCount(s.answers.fallbacks)} of ${plural(s.answers.modelAsked, 'model answer')} replaced by the facts answer`
          : 'no model configured or asked yet'
        : none
    },
    {
      id: 'grounded',
      title: 'Grounded',
      value: formatRate(s?.answers.groundedRate ?? null),
      detail: s ? 'model answers that passed the grounding check' : none
    },
    {
      id: 'errors',
      title: 'Errors',
      value: formatRate(s?.errors.rate ?? null),
      detail: s ? `${formatCount(s.errors.count)} of ${plural(s.requests.total, 'search request')}` : none
    },
    {
      id: 'cost',
      title: 'Cost per request',
      value: formatUsd(s?.costUsd.perRequest ?? null),
      detail: s
        ? `total ${formatUsd(s.costUsd.total)}${s.costUsd.unpricedRequests ? `, ${plural(s.costUsd.unpricedRequests, 'request')} without a published price` : ', local models cost $0'}`
        : none
    },
    {
      id: 'tokens',
      title: 'Tokens per request',
      value: s?.tokens.perRequest == null ? NOT_MEASURED : formatCount(Math.round(s.tokens.perRequest)),
      detail: s ? `${formatCount(s.tokens.input)} in, ${formatCount(s.tokens.output)} out in total` : none
    },
    {
      id: 'cache',
      title: 'Cache hit rate',
      value: formatRate(api.cache.hitRate),
      detail: `${formatCount(api.cache.hits)} of ${plural(reads, 'upstream read')}`
    },
    {
      id: 'requests',
      title: 'API requests',
      value: formatCount(api.requests.total),
      detail: `p95 ${formatMs(api.latencyMs.all.p95)}, ${formatCount(api.rateLimited)} rate-limited`
    }
  ];
};

const Summary: React.FC<{ data: OpsSummary }> = ({ data }) => {
  const s = data.search.summary;
  const api = data.api;
  const status = health(data);
  const statusClasses = ['2xx', '3xx', '4xx', '5xx'].filter((k) => api.requests.byStatus[k]);
  const counters = [
    ...statusClasses.map((k) => ({ key: k, label: `Responses ${k}`, count: api.requests.byStatus[k] })),
    { key: 'rate', label: 'Rate-limit rejections (429)', count: api.rateLimited },
    { key: 'upstream', label: 'Upstream errors', count: api.upstreamErrors.total },
    ...countRows(api.upstreamErrors.byKind).map((r) => ({ ...r, key: `up-${r.key}`, label: `Upstream: ${r.label}` })),
    { key: 'timeouts', label: 'Search timeouts', count: api.search.timeouts },
    { key: 'unreachable', label: 'Search unreachable', count: api.search.unavailable },
    { key: 'hits', label: 'Cache hits', count: api.cache.hits },
    { key: 'misses', label: 'Cache misses', count: api.cache.misses },
    { key: 'stale', label: 'Stale copies served', count: api.cache.stale }
  ];
  return (
    <>
      <p className="ops-health" data-tone={status.tone}>
        <ToneIcon tone={status.tone} />
        <strong>{TONE_LABEL[status.tone]}:</strong> {status.text}
      </p>

      {isEmpty(data) ? (
        <EmptyState
          title="No traffic yet"
          description="The numbers appear once the app is used. Ask a question or upload a catalogue, then refresh."
          action={
            <Link className="forma-button forma-focusable" data-variant="primary" data-size="md" to="/ask">
              <span className="forma-button-label">Ask a question</span>
            </Link>
          }
        />
      ) : (
        <>
          <section className="ops-section" aria-labelledby="ops-key-title">
            <h2 id="ops-key-title">Key numbers</h2>
            <ul className="ops-tiles" aria-labelledby="ops-key-title">
              {tiles(data).map((tile) => (
                <Tile key={tile.id} {...tile} />
              ))}
            </ul>
          </section>

          {s && (
            <LatencyTable
              id="ops-stages-title"
              title="Search latency by stage"
              firstColumn="Stage"
              rows={(['retrieval', 'firstToken', 'answer', 'total'] as const).map((k) => latencyRow(k, s.latencyMs[k]))}
            />
          )}
          {s && (
            <div className="ops-pair">
              <CountTable
                id="ops-writers-title"
                title="Who wrote the answers"
                firstColumn="Writer"
                valueColumn="Answers"
                rows={countRows(s.answers.bySource)}
                empty="No answers yet."
              />
              <CountTable
                id="ops-outcomes-title"
                title="How the answers ended"
                firstColumn="Outcome"
                valueColumn="Answers"
                rows={countRows(s.answers.byStatus)}
                empty="No answers yet."
              />
            </div>
          )}
          <LatencyTable
            id="ops-routes-title"
            title="API latency by route"
            firstColumn="Route"
            rows={Object.entries(api.latencyMs.byRoute)
              .map(([k, v]) => latencyRow(k, v))
              .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))}
          />
          <div className="ops-pair">
            <CountTable
              id="ops-counters-title"
              title="API counters"
              firstColumn="Counter"
              valueColumn="Since start"
              rows={counters}
              empty=""
            />
            {s && (
              <CountTable
                id="ops-models-title"
                title="Models"
                firstColumn="Provider"
                valueColumn="Calls"
                rows={s.models.map((m) => ({
                  key: `${m.provider}:${m.model}`,
                  label: `${m.provider} ${m.model}`,
                  count: m.calls
                }))}
                empty="No model calls yet: answers are built from the catalogue facts."
              />
            )}
            {s && s.errors.count > 0 && (
              <CountTable
                id="ops-errors-title"
                title="Search errors"
                firstColumn="Kind"
                valueColumn="Requests"
                rows={countRows(s.errors.byKind)}
                empty=""
              />
            )}
          </div>
        </>
      )}

      <p className="ops-muted ops-window">
        API: counted since {clock(new Date(api.startedAt))}; latency of the newest {formatCount(api.window.size)} of up
        to {formatCount(api.window.capacity)} requests.{' '}
        {s
          ? `Search: the last ${formatCount(s.window.size)} of up to ${formatCount(s.window.capacity)} requests (${formatCount(s.window.totalSeen)} since it started).`
          : `Search: ${data.search.status === 'not-configured' ? 'not configured' : 'not answering'}.`}{' '}
        Aggregates only: no questions or answers are stored. Routes:{' '}
        {Object.keys(api.requests.byRoute).map(label).join(', ') || 'none yet'}.
      </p>
    </>
  );
};

/**
 * Ops: what an operator hands a customer. Is the AI answering, how fast,
 * how often its answer is replaced by the facts, what it costs, and how the
 * API in front of it is doing. Values are text with units; tables carry the
 * detail; status is a word and a shape, not only a colour.
 */
const OpsPage: React.FC = () => {
  const { state, auto, setAuto, hidden, refresh } = useOpsSummary(apiBase(GRAPHQL_URL));
  const [announcement, setAnnouncement] = useState('');

  if (!OPS_AVAILABLE) {
    return (
      <div className="page ops-page">
        <PageState title="Ops needs the Pokédex service" description="The Ops numbers come from the API adapter." />
      </div>
    );
  }

  const refreshNow = async () => {
    setAnnouncement('');
    if (await refresh()) setAnnouncement(`Numbers updated at ${clock(new Date())}.`);
  };

  let refreshNote = 'Auto-refresh is off. Use Refresh now.';
  if (auto && hidden) refreshNote = 'Auto-refresh paused while this tab is hidden.';
  else if (auto) refreshNote = `Auto-refresh every ${REFRESH_MS / 1000} s.`;

  return (
    <div className="page ops-page">
      <div className="page-heading">
        <h1>Ops</h1>
      </div>
      <p className="ops-intro">
        Is the AI answering, how fast, how often it falls back to the facts answer, and what it costs, from this server
        and its search service.
      </p>

      <div className="ops-toolbar">
        <Button variant="secondary" onPress={() => void refreshNow()}>
          Refresh now
        </Button>
        <Button variant="ghost" aria-pressed={auto} iconStart={<SwitchMark on={auto} />} onPress={() => setAuto(!auto)}>
          Auto-refresh every {REFRESH_MS / 1000} s
        </Button>
        <p className="ops-muted ops-toolbar__note">
          {state.status === 'ready' && <>Updated {clock(state.updatedAt)}. </>}
          {refreshNote}
        </p>
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>

      {state.status === 'loading' && (
        <div className="ops-loading" aria-busy="true">
          <span className="visually-hidden">Loading the Ops numbers…</span>
          <Skeleton height={96} />
          <Skeleton height={96} />
          <Skeleton height={96} />
        </div>
      )}
      {state.status === 'error' && (
        <ErrorState
          title="The Ops numbers could not be loaded"
          description={`The request failed: ${state.message}.`}
          onRetry={() => void refresh()}
          retryLabel="Try again"
        />
      )}
      {state.status === 'ready' && (
        <>
          {state.refreshError && (
            <p className="notice notice--warning" role="alert">
              Could not refresh ({state.refreshError}). Showing the numbers from {clock(state.updatedAt)}.
            </p>
          )}
          <Summary data={state.data} />
        </>
      )}
    </div>
  );
};

export default OpsPage;
