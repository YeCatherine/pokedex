/**
 * The gateway's own spans: one client span per call to the search service,
 * exported as OTLP/HTTP JSON when OTEL_EXPORTER_OTLP_ENDPOINT is set.
 *
 * The gateway calls no model itself, so its spans carry no gen_ai.* fields
 * (the search service's model-call spans do, and the dashboard counts those;
 * a copy here would count every call twice). What they add is the root of
 * the trace (each span's id is the one sent downstream in `traceparent`, so
 * the service's spans hang under it) and, for answers, `pokedex.answer_status`
 * and `pokedex.fallback` as the browser received them.
 *
 * No OpenTelemetry SDK: OTLP/JSON is a documented wire format
 * (https://opentelemetry.io/docs/specs/otlp/#json-protobuf-encoding) and one
 * POST per batch is all this needs. Export never fails a request.
 */
export const FALLBACK = 'pokedex.fallback';

/** Answer statuses where no fallback happened (services/search metrics.py NOT_FALLBACK). */
const NOT_FALLBACK = new Set(['ok', 'no-matches', 'not-asked', 'off', 'pending', 'stopped', 'refused']);

/** True when a model was asked but the facts (or nothing) were served instead. */
export const isFallback = (answerStatus: string): boolean => !NOT_FALLBACK.has(answerStatus);

export type Attribute = string | number | boolean;

export interface FinishedSpan {
  name: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  startMs: number;
  endMs: number;
  attributes: Record<string, Attribute>;
  /** Set when the call failed (timeout, unavailable): the span status is ERROR. */
  error?: string;
}

export interface SpanSink {
  record(span: FinishedSpan): void;
}

export const SPAN_SINK = Symbol('SPAN_SINK');

type PostLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ ok: boolean; status: number }>;

const value = (v: Attribute) =>
  typeof v === 'boolean'
    ? { boolValue: v }
    : typeof v === 'number'
      ? Number.isInteger(v)
        ? { intValue: String(v) }
        : { doubleValue: v }
      : { stringValue: v };

const nanos = (ms: number) => `${BigInt(Math.round(ms * 1000)) * 1000n}`;

/** Batches spans and POSTs them to `<endpoint>/v1/traces` every second (or on flush). */
export class OtlpHttpExporter implements SpanSink {
  private queue: FinishedSpan[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly url: string;

  constructor(
    endpoint: string,
    private readonly post: PostLike = (url, init) => fetch(url, init),
    private readonly serviceName = 'pokedex-api',
    private readonly maxBatch = 256
  ) {
    this.url = `${endpoint.replace(/\/+$/, '')}/v1/traces`;
  }

  record(span: FinishedSpan): void {
    this.queue.push(span);
    if (this.queue.length >= this.maxBatch) void this.flush();
    else if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), 1000);
      this.timer.unref?.();
    }
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const batch = this.queue;
    this.queue = [];
    if (!batch.length) return;
    const body = {
      resourceSpans: [
        {
          resource: {
            attributes: [{ key: 'service.name', value: { stringValue: this.serviceName } }]
          },
          scopeSpans: [
            {
              scope: { name: 'pokedex-api' },
              spans: batch.map((s) => ({
                traceId: s.traceId,
                spanId: s.spanId,
                ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                name: s.name,
                kind: 3, // SPAN_KIND_CLIENT: a call to the search service
                startTimeUnixNano: nanos(s.startMs),
                endTimeUnixNano: nanos(s.endMs),
                attributes: Object.entries(s.attributes).map(([key, v]) => ({
                  key,
                  value: value(v)
                })),
                status: s.error ? { code: 2, message: s.error } : { code: 0 }
              }))
            }
          ]
        }
      ]
    };
    try {
      await this.post(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      // Tracing must never break a request: the batch is dropped.
    }
  }
}

/** The exporter when OTEL_EXPORTER_OTLP_ENDPOINT is set (the standard OpenTelemetry variable), else none. */
export const spanSinkFromEnv = (env: Record<string, string | undefined> = process.env): SpanSink | undefined =>
  env.OTEL_EXPORTER_OTLP_ENDPOINT ? new OtlpHttpExporter(env.OTEL_EXPORTER_OTLP_ENDPOINT) : undefined;
