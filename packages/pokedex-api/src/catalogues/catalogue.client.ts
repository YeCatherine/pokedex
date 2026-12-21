import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { ApiConfig } from '../config';
import { OpsMetrics } from '../ops/ops-metrics';
import { API_CONFIG } from '../tokens';
import { FetchLike, Json, SEARCH_FETCH, SearchAnswerText, SearchClient, toAnswerText, unavailable } from '../search/search.client';
import { childOf } from '../search/trace-context';
import { OWNER_HEADER } from './client-id';

/** Which column plays which part; the same keys in the API and the service. */
export interface CatalogueMapping {
  id: string | null;
  name: string;
  text: string[];
  numeric: string[];
  categorical: string[];
}

export interface CatalogueRowError {
  row: number;
  column: string | null;
  message: string;
  action: 'skipped' | 'kept';
}

export interface CatalogueInfo {
  id: string;
  name: string;
  rows: number;
  items: number;
  skippedRows: number;
  columns: string[];
  mapping: CatalogueMapping;
  inferred: boolean;
  errors: CatalogueRowError[];
  errorCount: number;
  buildMs: number;
  limits: { maxBytes: number; maxRows: number; maxColumns: number; maxCatalogues: number };
}

export interface CatalogueHit {
  id: string;
  name: string;
  score: number;
  why: string[];
  /** The row's categories and numbers, keyed by the file's own column names. */
  fields: Record<string, string | number | null>;
}

export interface CatalogueFilter {
  text: string;
  names: string[];
  categories: Array<{ column: string; values: string[] }>;
  ranges: Array<{ column: string; min: number | null; max: number | null }>;
  sortBy: string | null;
  descending: boolean;
}

export interface CatalogueSearch {
  catalogueId: string;
  hits: CatalogueHit[];
  filter: CatalogueFilter;
  facets: Array<{ column: string; values: Array<{ value: string; count: number }> }>;
  answer: SearchAnswerText | null;
  answerStatus: string;
  traceId: string;
}

export interface CatalogueUpload {
  name: string;
  content: string;
  format?: 'csv' | 'json';
  mapping?: CatalogueMapping;
}

/** The service's own answer for a refused request: same status, `{ code, message }`. */
const refused = (status: number, body: Json): HttpException | undefined => {
  if (![400, 404, 413, 422].includes(status)) return undefined;
  const detail = Array.isArray(body?.detail) ? body.detail[0] : null;
  const code = typeof body?.code === 'string' ? body.code : 'invalid';
  const message =
    typeof body?.message === 'string' ? body.message : detail ? `${(detail.loc ?? []).slice(1).join('.')}: ${detail.msg}` : `Search answered ${status}`;
  return new HttpException({ code, message }, status);
};

const down = (error: unknown) =>
  new HttpException(
    { code: 'SEARCH_UNAVAILABLE', error: error instanceof Error ? error.message : 'Search is unreachable' },
    HttpStatus.SERVICE_UNAVAILABLE
  );

export const toCatalogueInfo = (b: Json): CatalogueInfo => ({
  id: String(b.id),
  name: String(b.name),
  rows: Number(b.rows),
  items: Number(b.items),
  skippedRows: Number(b.skipped_rows ?? 0),
  columns: (b.columns ?? []).map(String),
  mapping: {
    id: b.mapping?.id ?? null,
    name: String(b.mapping?.name ?? ''),
    text: (b.mapping?.text ?? []).map(String),
    numeric: (b.mapping?.numeric ?? []).map(String),
    categorical: (b.mapping?.categorical ?? []).map(String)
  },
  inferred: Boolean(b.inferred),
  errors: (b.errors ?? []).map((e: Json) => ({
    row: Number(e.row),
    column: e.column ?? null,
    message: String(e.message),
    action: e.action === 'skipped' ? 'skipped' : 'kept'
  })),
  errorCount: Number(b.error_count ?? 0),
  buildMs: Number(b.build_ms ?? 0),
  limits: {
    maxBytes: Number(b.limits?.max_bytes ?? 0),
    maxRows: Number(b.limits?.max_rows ?? 0),
    maxColumns: Number(b.limits?.max_columns ?? 0),
    maxCatalogues: Number(b.limits?.max_catalogues ?? 0)
  }
});

/** Column names are the customer's own: they are kept as they are, never camel-cased. */
export const toCatalogueSearch = (b: Json, traceId: string): CatalogueSearch => {
  if (!Array.isArray(b?.hits) || typeof b.parsed !== 'object' || !b.parsed) throw unavailable('Search answered without hits');
  const p: Json = b.parsed;
  return {
    catalogueId: String(b.catalogue_id ?? ''),
    hits: b.hits.map((h: Json) => ({
      id: String(h.id),
      name: String(h.name),
      score: Number(h.score),
      why: (h.why ?? []).map(String),
      fields: { ...(h.fields ?? {}) }
    })),
    filter: {
      text: String(p.text ?? ''),
      names: (p.names ?? []).map(String),
      categories: Object.entries(p.categories ?? {}).map(([column, values]) => ({ column, values: (values as unknown[]).map(String) })),
      ranges: Object.entries(p.ranges ?? {}).map(([column, r]) => ({
        column,
        min: (r as Json)?.min ?? null,
        max: (r as Json)?.max ?? null
      })),
      sortBy: p.sort_by ?? null,
      descending: p.descending !== false
    },
    facets: Object.entries(b.facets ?? {}).map(([column, counts]) => ({
      column,
      values: Object.entries(counts as Record<string, number>).map(([value, count]) => ({ value, count: Number(count) }))
    })),
    answer: b.answer ? toAnswerText(b.answer) : null,
    answerStatus: String(b.answer_status ?? 'not-asked'),
    traceId
  };
};

/** Bring your own catalogue, relayed to the search service (services/search /catalogues). */
@Injectable()
export class CatalogueClient {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SEARCH_FETCH) private readonly fetchFn: FetchLike,
    private readonly search: SearchClient,
    @Optional() private readonly metrics: OpsMetrics = new OpsMetrics()
  ) {}

  private async call(
    method: 'GET' | 'POST',
    path: string,
    payload: unknown,
    owner: string,
    incomingTraceparent: unknown,
    timeoutMs: number
  ): Promise<{ body: Json; traceId: string }> {
    if (!this.config.searchServiceUrl) throw down(new Error('Search is not configured on this server'));
    const trace = childOf(incomingTraceparent);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let status: number;
    let body: Json;
    try {
      const res = await this.fetchFn(`${this.config.searchServiceUrl}${path}`, {
        method,
        headers: { 'content-type': 'application/json', traceparent: trace.traceparent, [OWNER_HEADER]: owner },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: controller.signal
      });
      status = res.status;
      body = (await res.json()) as Json;
    } catch {
      this.metrics.searchFailure(controller.signal.aborted ? 'timeout' : 'unavailable');
      throw down(new Error(controller.signal.aborted ? `Search did not answer within ${timeoutMs}ms` : 'Search is unreachable'));
    } finally {
      clearTimeout(timer);
    }
    if (status === 200 || status === 201) return { body, traceId: typeof body?.trace_id === 'string' ? body.trace_id : trace.traceId };
    const refusal = refused(status, body);
    if (refusal) throw refusal;
    this.metrics.searchFailure('unavailable');
    throw down(new Error(`Search answered ${status}`));
  }

  /** Every call names the client's namespace (`owner`): the service keeps one client's catalogues from another. */
  async upload(upload: CatalogueUpload, owner: string, incomingTraceparent?: unknown): Promise<CatalogueInfo> {
    const { body } = await this.call('POST', '/catalogues', upload, owner, incomingTraceparent, this.config.catalogueTimeoutMs);
    return toCatalogueInfo(body);
  }

  async info(id: string, owner: string, incomingTraceparent?: unknown): Promise<CatalogueInfo> {
    const { body } = await this.call('GET', `/catalogues/${id}`, undefined, owner, incomingTraceparent, this.config.searchTimeoutMs);
    return toCatalogueInfo(body);
  }

  async find(id: string, owner: string, q: string, first: number, answer: boolean, incomingTraceparent?: unknown): Promise<CatalogueSearch> {
    const { body, traceId } = await this.call(
      'POST',
      `/catalogues/${id}/search`,
      { q, k: first, answer },
      owner,
      incomingTraceparent,
      this.config.searchTimeoutMs
    );
    return toCatalogueSearch(body, traceId);
  }

  /** Hits, the draft and the checked answer, with the same timeouts and abort as /search/stream. */
  stream(id: string, owner: string, q: string, first: number, incomingTraceparent: unknown, abort: AbortController) {
    return this.search.relay(`/catalogues/${id}/search/stream`, { q, k: first }, incomingTraceparent, toCatalogueSearch, {
      abort,
      rejected: refused,
      headers: { [OWNER_HEADER]: owner }
    });
  }
}
