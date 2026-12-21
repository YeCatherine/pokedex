import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, PageState, Skeleton } from '../../Components/UI/kit';
import { GRAPHQL_URL, OPS_AVAILABLE } from '../../config';
import { useI18n, type I18n, type MessageKey } from '../../i18n';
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
  notMeasured
} from './model';
import type { OpsSummary } from './types';
import { REFRESH_MS, useOpsSummary, type OpsProblem } from './useOpsSummary';
import './ops.css';

/** Percentile column names: the same symbols in every language. */
const P50 = 'p50';
const P95 = 'p95';

const clock = (date: Date, language: string): string => date.toLocaleTimeString(language, { hourCycle: 'h23' });

/** Why a request failed, in words that fit "The request failed: …" and "Could not refresh (…)". */
const reason = (problem: OpsProblem, t: I18n['t']): string =>
  problem.kind === 'status'
    ? t('ops.reason.status', { status: String(problem.status) })
    : t(`ops.reason.${problem.kind}`);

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
const Tile: React.FC<TileProps & { none: string }> = ({ id, title, value, detail, none }) => (
  <Card as="li" className="ops-tile" aria-labelledby={`ops-tile-${id}`}>
    <p className="ops-tile__label" id={`ops-tile-${id}`}>
      {title}
    </p>
    <p className={value === none ? 'ops-tile__value ops-tile__value--none' : 'ops-tile__value'}>{value}</p>
    <p className="ops-tile__detail">{detail}</p>
  </Card>
);

const LatencyTable: React.FC<{ id: string; title: string; firstColumn: string; rows: LatencyRow[] }> = ({
  id,
  title,
  firstColumn,
  rows
}) => {
  const i18n = useI18n();
  return (
    <section className="ops-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className="ops-table-wrap" role="region" aria-labelledby={id} tabIndex={0}>
        <table className="ops-table" aria-labelledby={id}>
          <thead>
            <tr>
              <th scope="col">{firstColumn}</th>
              <th scope="col" className="ops-num">
                {i18n.t('ops.col.requests')}
              </th>
              <th scope="col" className="ops-num">
                {P50}
              </th>
              <th scope="col" className="ops-num">
                {P95}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td className="ops-num">{formatCount(row.count, i18n)}</td>
                <td className="ops-num">{row.p50}</td>
                <td className="ops-num">{row.p95}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

const CountTable: React.FC<{
  id: string;
  title: string;
  firstColumn: string;
  valueColumn: string;
  rows: Array<{ key: string; label: string; count: number | string }>;
  empty: string;
}> = ({ id, title, firstColumn, valueColumn, rows, empty }) => {
  const i18n = useI18n();
  return (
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
                <td className="ops-num">{typeof row.count === 'number' ? formatCount(row.count, i18n) : row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
};

const tiles = (data: OpsSummary, w: I18n): TileProps[] => {
  const { t, plural } = w;
  const s = data.search.summary;
  const api = data.api;
  const none = t(data.search.status === 'not-configured' ? 'ops.none.off' : 'ops.none.down');
  const reads = api.cache.hits + api.cache.misses + api.cache.stale;
  const count = (n: number) => formatCount(n, w);
  return [
    {
      id: 'answer',
      title: t('ops.tile.answer'),
      value: formatMs(s?.latencyMs.total.p95 ?? null, w),
      detail: s
        ? t('ops.tile.answer.detail', {
            p50: formatMs(s.latencyMs.total.p50, w),
            requests: plural('ops.requests', s.latencyMs.total.count)
          })
        : none
    },
    {
      id: 'first',
      title: t('ops.tile.first'),
      value: formatMs(s?.latencyMs.firstToken.p50 ?? null, w),
      detail: s ? t('ops.tile.first.detail', { p95: formatMs(s.latencyMs.firstToken.p95, w) }) : none
    },
    {
      id: 'fallback',
      title: t('ops.tile.fallback'),
      value: formatRate(s?.answers.fallbackRate ?? null, w),
      detail: s
        ? s.answers.modelAsked
          ? t('ops.tile.fallback.detail', {
              fallbacks: count(s.answers.fallbacks),
              answers: plural('ops.modelAnswers', s.answers.modelAsked)
            })
          : t('ops.tile.fallback.none')
        : none
    },
    {
      id: 'grounded',
      title: t('ops.tile.grounded'),
      value: formatRate(s?.answers.groundedRate ?? null, w),
      detail: s ? t('ops.tile.grounded.detail') : none
    },
    {
      id: 'errors',
      title: t('ops.tile.errors'),
      value: formatRate(s?.errors.rate ?? null, w),
      detail: s
        ? t('ops.tile.errors.detail', {
            errors: count(s.errors.count),
            requests: plural('ops.searchRequests', s.requests.total)
          })
        : none
    },
    {
      id: 'cost',
      title: t('ops.tile.cost'),
      value: formatUsd(s?.costUsd.perRequest ?? null, w),
      detail: s
        ? s.costUsd.unpricedRequests
          ? t('ops.tile.cost.unpriced', {
              total: formatUsd(s.costUsd.total, w),
              unpriced: plural('ops.unpriced', s.costUsd.unpricedRequests)
            })
          : t('ops.tile.cost.local', { total: formatUsd(s.costUsd.total, w) })
        : none
    },
    {
      id: 'tokens',
      title: t('ops.tile.tokens'),
      value: s?.tokens.perRequest == null ? notMeasured(w) : count(Math.round(s.tokens.perRequest)),
      detail: s ? t('ops.tile.tokens.detail', { input: count(s.tokens.input), output: count(s.tokens.output) }) : none
    },
    {
      id: 'cache',
      title: t('ops.tile.cache'),
      value: formatRate(api.cache.hitRate, w),
      detail: t('ops.tile.cache.detail', { hits: count(api.cache.hits), reads: plural('ops.upstreamReads', reads) })
    },
    {
      id: 'requests',
      title: t('ops.tile.requests'),
      value: count(api.requests.total),
      detail: t('ops.tile.requests.detail', {
        p95: formatMs(api.latencyMs.all.p95, w),
        limited: count(api.rateLimited)
      })
    }
  ];
};

const Summary: React.FC<{ data: OpsSummary }> = ({ data }) => {
  const i18n = useI18n();
  const { t, language } = i18n;
  const s = data.search.summary;
  const api = data.api;
  const status = health(data, i18n);
  const count = (n: number) => formatCount(n, i18n);
  const statusClasses = ['2xx', '3xx', '4xx', '5xx'].filter((k) => api.requests.byStatus[k]);
  const counters = [
    ...statusClasses.map((k) => ({
      key: k,
      label: t('ops.counter.responses', { status: k }),
      count: api.requests.byStatus[k]
    })),
    { key: 'rate', label: t('ops.counter.rate'), count: api.rateLimited },
    { key: 'upstream', label: t('ops.counter.upstream'), count: api.upstreamErrors.total },
    ...countRows(api.upstreamErrors.byKind, i18n).map((r) => ({
      ...r,
      key: `up-${r.key}`,
      label: t('ops.counter.upstreamKind', { kind: r.label })
    })),
    { key: 'timeouts', label: t('ops.counter.timeouts'), count: api.search.timeouts },
    { key: 'unreachable', label: t('ops.counter.unreachable'), count: api.search.unavailable },
    { key: 'hits', label: t('ops.counter.hits'), count: api.cache.hits },
    { key: 'misses', label: t('ops.counter.misses'), count: api.cache.misses },
    { key: 'stale', label: t('ops.counter.stale'), count: api.cache.stale }
  ];
  return (
    <>
      <p className="ops-health" data-tone={status.tone}>
        <ToneIcon tone={status.tone} />
        <strong>{t('ops.toneLead', { tone: t(`ops.tone.${status.tone}` as MessageKey) })}</strong> {status.text}
      </p>

      {isEmpty(data) ? (
        <EmptyState
          title={t('ops.empty.title')}
          description={t('ops.empty.body')}
          action={
            <Link className="forma-button forma-focusable" data-variant="primary" data-size="md" to="/ask">
              <span className="forma-button-label">{t('ops.empty.action')}</span>
            </Link>
          }
        />
      ) : (
        <>
          <section className="ops-section" aria-labelledby="ops-key-title">
            <h2 id="ops-key-title">{t('ops.keyNumbers')}</h2>
            <ul className="ops-tiles" aria-labelledby="ops-key-title">
              {tiles(data, i18n).map((tile) => (
                <Tile key={tile.id} {...tile} none={notMeasured(i18n)} />
              ))}
            </ul>
          </section>

          {s && (
            <LatencyTable
              id="ops-stages-title"
              title={t('ops.stages')}
              firstColumn={t('ops.col.stage')}
              rows={(['retrieval', 'firstToken', 'answer', 'total'] as const).map((k) =>
                latencyRow(k, s.latencyMs[k], i18n)
              )}
            />
          )}
          {s && (
            <div className="ops-pair">
              <CountTable
                id="ops-writers-title"
                title={t('ops.writers')}
                firstColumn={t('ops.col.writer')}
                valueColumn={t('ops.col.answers')}
                rows={countRows(s.answers.bySource, i18n)}
                empty={t('ops.noAnswers')}
              />
              <CountTable
                id="ops-outcomes-title"
                title={t('ops.outcomes')}
                firstColumn={t('ops.col.outcome')}
                valueColumn={t('ops.col.answers')}
                rows={countRows(s.answers.byStatus, i18n)}
                empty={t('ops.noAnswers')}
              />
            </div>
          )}
          <LatencyTable
            id="ops-routes-title"
            title={t('ops.routes')}
            firstColumn={t('ops.col.route')}
            rows={Object.entries(api.latencyMs.byRoute)
              .map(([k, v]) => latencyRow(k, v, i18n))
              .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))}
          />
          <div className="ops-pair">
            <CountTable
              id="ops-counters-title"
              title={t('ops.counters')}
              firstColumn={t('ops.col.counter')}
              valueColumn={t('ops.col.sinceStart')}
              rows={counters}
              empty=""
            />
            {s && (
              <CountTable
                id="ops-models-title"
                title={t('ops.models')}
                firstColumn={t('ops.col.provider')}
                valueColumn={t('ops.col.calls')}
                rows={s.models.map((m) => ({
                  key: `${m.provider}:${m.model}`,
                  label: `${m.provider} ${m.model}`,
                  count: m.calls
                }))}
                empty={t('ops.noModelCalls')}
              />
            )}
            {s && s.errors.count > 0 && (
              <CountTable
                id="ops-errors-title"
                title={t('ops.searchErrors')}
                firstColumn={t('ops.col.kind')}
                valueColumn={t('ops.col.requests')}
                rows={countRows(s.errors.byKind, i18n)}
                empty=""
              />
            )}
          </div>
        </>
      )}

      <p className="ops-muted ops-window">
        {t('ops.window.api', {
          time: clock(new Date(api.startedAt), language),
          size: count(api.window.size),
          capacity: count(api.window.capacity)
        })}{' '}
        {s
          ? t('ops.window.search', {
              size: count(s.window.size),
              capacity: count(s.window.capacity),
              seen: count(s.window.totalSeen)
            })
          : t(data.search.status === 'not-configured' ? 'ops.window.notConfigured' : 'ops.window.notAnswering')}{' '}
        {t('ops.window.privacy', {
          routes:
            Object.keys(api.requests.byRoute)
              .map((k) => label(k, i18n))
              .join(t('answer.list')) || t('ops.window.noRoutes')
        })}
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
  const i18n = useI18n();
  const { t, language } = i18n;
  const { state, auto, setAuto, hidden, backoffMs, refresh } = useOpsSummary(apiBase(GRAPHQL_URL));
  const [announcement, setAnnouncement] = useState('');
  const seconds = REFRESH_MS / 1000;

  if (!OPS_AVAILABLE) {
    return (
      <div className="page ops-page">
        <PageState title={t('ops.unavailable.title')} description={t('ops.unavailable.body')} />
      </div>
    );
  }

  const refreshNow = async () => {
    setAnnouncement('');
    if (await refresh()) setAnnouncement(t('ops.updatedAt', { time: clock(new Date(), language) }));
  };

  let refreshNote = t('ops.autoOff');
  if (auto && hidden) refreshNote = t('ops.autoPaused');
  else if (auto && backoffMs !== null) refreshNote = t('ops.backoff', { seconds: Math.ceil(backoffMs / 1000) });
  else if (auto) refreshNote = t('ops.autoOn', { seconds });

  return (
    <div className="page ops-page">
      <div className="page-heading">
        <h1>{t('nav.ops')}</h1>
      </div>
      <p className="ops-intro">{t('ops.intro')}</p>

      <div className="ops-toolbar">
        <Button variant="secondary" onPress={() => void refreshNow()}>
          {t('ops.refreshNow')}
        </Button>
        <Button variant="ghost" aria-pressed={auto} iconStart={<SwitchMark on={auto} />} onPress={() => setAuto(!auto)}>
          {t('ops.autoRefresh', { seconds })}
        </Button>
        <p className="ops-muted ops-toolbar__note">
          {state.status === 'ready' && <>{t('ops.updated', { time: clock(state.updatedAt, language) })} </>}
          {refreshNote}
        </p>
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>

      {state.status === 'loading' && (
        <div className="ops-loading" aria-busy="true">
          <span className="visually-hidden">{t('ops.loading')}</span>
          <Skeleton height={96} />
          <Skeleton height={96} />
          <Skeleton height={96} />
        </div>
      )}
      {state.status === 'error' && (
        <ErrorState
          title={t('ops.error.title')}
          description={t('ops.error.body', { reason: reason(state.problem, t) })}
          onRetry={() => void refresh()}
          retryLabel={t('ops.error.retry')}
        />
      )}
      {state.status === 'ready' && (
        <>
          {state.refreshError && (
            <p className="notice notice--warning" role="alert">
              {t('ops.refreshError', {
                reason: reason(state.refreshError, t),
                time: clock(state.updatedAt, language)
              })}
            </p>
          )}
          <Summary data={state.data} />
        </>
      )}
    </div>
  );
};

export default OpsPage;
