import type { LatencyStats, OpsSummary } from './types';

/**
 * Formatting for the Ops page. Every number is text with its unit, and
 * "not measured yet" is said in words rather than shown as 0.
 */
export const NOT_MEASURED = 'not measured yet';

/** 0.4 -> "0.4 ms", 412.3 -> "412 ms", 1234 -> "1.23 s". */
export const formatMs = (ms: number | null): string => {
  if (ms === null || !Number.isFinite(ms)) return NOT_MEASURED;
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  if (ms >= 10) return `${Math.round(ms)} ms`;
  return `${Math.round(ms * 10) / 10} ms`;
};

/** A share as a percentage with one decimal: 0.3333 -> "33.3%". */
export const formatRate = (rate: number | null): string =>
  rate === null || !Number.isFinite(rate) ? NOT_MEASURED : `${(Math.round(rate * 1000) / 10).toLocaleString('en')}%`;

/** US dollars: whole cents when large, else up to six decimals (a local model is $0). */
export const formatUsd = (usd: number | null): string => {
  if (usd === null || !Number.isFinite(usd)) return NOT_MEASURED;
  if (usd === 0) return '$0';
  if (usd >= 0.01) return `$${usd.toFixed(2)}`;
  return `$${usd.toFixed(6).replace(/0+$/, '')}`;
};

export const formatCount = (n: number): string => n.toLocaleString('en');

/** "3 of 9" style detail, with the right plural. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${formatCount(n)} ${n === 1 ? one : many}`;

/** Readable names for the keys the services use. */
const LABELS: Record<string, string> = {
  rest: 'Catalogue (REST)',
  graphql: 'GraphQL',
  search: 'Ask stream',
  catalogues: 'Your data',
  other: 'Other',
  stream: 'Ask (streamed)',
  describe: 'Describe',
  catalogue_search: 'Your data search',
  catalogue_stream: 'Your data (streamed)',
  retrieval: 'Retrieval',
  firstToken: 'First words of the answer',
  answer: 'Writing the answer',
  total: 'Whole request',
  model: 'Model',
  facts: 'Facts (no model)',
  ok: 'Shown as written',
  ungrounded: 'Failed the grounding check',
  timeout: 'Model timed out',
  unavailable: 'Model unreachable',
  malformed: 'Model reply unreadable',
  stopped: 'Stopped by the reader',
  'no-matches': 'No matches to answer from',
  model_timeout: 'Model timed out',
  model_unavailable: 'Model unreachable',
  model_malformed: 'Model reply unreadable',
  internal: 'Server error',
  rate_limited: 'Upstream rate limit',
  malformed_upstream: 'Malformed upstream body'
};
export const label = (key: string): string => LABELS[key] ?? key.replace(/[_-]/g, ' ');

export interface LatencyRow {
  key: string;
  label: string;
  count: number;
  p50: string;
  p95: string;
}

export const latencyRow = (key: string, stats: LatencyStats): LatencyRow => ({
  key,
  label: label(key),
  count: stats.count,
  p50: formatMs(stats.p50),
  p95: formatMs(stats.p95)
});

export type Health = { tone: 'ok' | 'warning' | 'critical' | 'neutral'; text: string };

/**
 * One line on whether the AI is working, from the numbers: the search
 * service answers, its error rate, and how often the model's answer was
 * replaced by the facts. Always words, never colour alone.
 */
export const health = (summary: OpsSummary): Health => {
  const { status, summary: s } = summary.search;
  if (status === 'not-configured') return { tone: 'neutral', text: 'Search is not configured on this server.' };
  if (status === 'unavailable' || !s) return { tone: 'critical', text: 'The search service is not answering.' };
  if (!s.requests.total) return { tone: 'neutral', text: 'Search is up; no questions asked yet.' };
  const errors = s.errors.rate ?? 0;
  const fallback = s.answers.fallbackRate ?? 0;
  if (errors >= 0.1) return { tone: 'critical', text: `${formatRate(errors)} of requests failed.` };
  if (errors > 0 || fallback >= 0.25)
    return {
      tone: 'warning',
      text: `Answering, with ${formatRate(errors)} errors and ${formatRate(s.answers.fallbackRate)} fallbacks to the facts.`
    };
  return { tone: 'ok', text: 'Answering normally.' };
};

/** Whether anything has been measured yet (empty state). */
export const isEmpty = (summary: OpsSummary): boolean =>
  summary.api.requests.total === 0 && (summary.search.summary?.requests.total ?? 0) === 0;

/** Rows of a count map, largest first, then by name. */
export const countRows = (counts: Record<string, number>): Array<{ key: string; label: string; count: number }> =>
  Object.entries(counts)
    .map(([key, count]) => ({ key, label: label(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
