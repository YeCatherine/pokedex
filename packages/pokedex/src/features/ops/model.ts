import { EN, type MessageKey, type Wording } from '../../i18n';
import type { LatencyStats, OpsSummary } from './types';

/**
 * Formatting for the Ops page, in the chosen language (pass the page's
 * Wording; English by default). Every number is text with its unit, and
 * "not measured yet" is said in words rather than shown as 0.
 */
export const notMeasured = (w: Wording = EN): string => w.t('ops.notMeasured');
/** The English "not measured yet". */
export const NOT_MEASURED = notMeasured();

/** 0.4 -> "0.4 ms", 412.3 -> "412 ms", 1234 -> "1.23 s". */
export const formatMs = (ms: number | null, w: Wording = EN): string => {
  if (ms === null || !Number.isFinite(ms)) return notMeasured(w);
  if (ms >= 1000) return `${w.formatNumber(ms / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;
  if (ms >= 10) return `${w.formatNumber(Math.round(ms))} ms`;
  return `${w.formatNumber(Math.round(ms * 10) / 10)} ms`;
};

/** A share as a percentage with one decimal: 0.3333 -> "33.3%". */
export const formatRate = (rate: number | null, w: Wording = EN): string =>
  rate === null || !Number.isFinite(rate)
    ? notMeasured(w)
    : w.formatNumber(Math.round(rate * 1000) / 1000, { style: 'percent', maximumFractionDigits: 1 });

/** US dollars: whole cents when large, else up to six decimals (a local model is $0). */
export const formatUsd = (usd: number | null, w: Wording = EN): string => {
  if (usd === null || !Number.isFinite(usd)) return notMeasured(w);
  const digits = usd === 0 ? 0 : usd >= 0.01 ? 2 : 6;
  return w.formatNumber(usd, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: usd >= 0.01 ? 2 : 0,
    maximumFractionDigits: digits
  });
};

export const formatCount = (n: number, w: Wording = EN): string => w.formatNumber(n);

/** Readable names for the keys the services use (ops.label.*); unknown keys as words. */
export const label = (key: string, w: Wording = EN): string => {
  const text = w.t(`ops.label.${key}` as MessageKey);
  return text === undefined || text === `ops.label.${key}` ? key.replace(/[_-]/g, ' ') : text;
};

export interface LatencyRow {
  key: string;
  label: string;
  count: number;
  p50: string;
  p95: string;
}

export const latencyRow = (key: string, stats: LatencyStats, w: Wording = EN): LatencyRow => ({
  key,
  label: label(key, w),
  count: stats.count,
  p50: formatMs(stats.p50, w),
  p95: formatMs(stats.p95, w)
});

export type Health = { tone: 'ok' | 'warning' | 'critical' | 'neutral'; text: string };

/**
 * One line on whether the AI is working, from the numbers: the search
 * service answers, its error rate, and how often the model's answer was
 * replaced by the facts. Always words, never colour alone.
 */
export const health = (summary: OpsSummary, w: Wording = EN): Health => {
  const { t } = w;
  const { status, summary: s } = summary.search;
  if (status === 'not-configured') return { tone: 'neutral', text: t('ops.health.notConfigured') };
  if (status === 'unavailable' || !s) return { tone: 'critical', text: t('ops.health.down') };
  if (!s.requests.total) return { tone: 'neutral', text: t('ops.health.idle') };
  const errors = s.errors.rate ?? 0;
  const fallback = s.answers.fallbackRate ?? 0;
  if (errors >= 0.1) return { tone: 'critical', text: t('ops.health.failing', { rate: formatRate(errors, w) }) };
  if (errors > 0 || fallback >= 0.25)
    return {
      tone: 'warning',
      text: t('ops.health.degraded', {
        errors: formatRate(errors, w),
        fallbacks: formatRate(s.answers.fallbackRate, w)
      })
    };
  return { tone: 'ok', text: t('ops.health.ok') };
};

/** Whether anything has been measured yet (empty state). */
export const isEmpty = (summary: OpsSummary): boolean =>
  summary.api.requests.total === 0 && (summary.search.summary?.requests.total ?? 0) === 0;

/** Rows of a count map, largest first, then by name. */
export const countRows = (
  counts: Record<string, number>,
  w: Wording = EN
): Array<{ key: string; label: string; count: number }> =>
  Object.entries(counts)
    .map(([key, count]) => ({ key, label: label(key, w), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
