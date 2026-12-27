import { randomBytes } from 'crypto';

/**
 * W3C Trace Context (https://www.w3.org/TR/trace-context/): the adapter
 * continues the caller's trace when the request carries a valid
 * `traceparent`, or starts one, and hands a child `traceparent` to the
 * search service, so its spans join the same trace.
 */
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE = '0'.repeat(32);
const ZERO_SPAN = '0'.repeat(16);

export interface TraceContext {
  traceId: string;
  /** This adapter's span for the outgoing call. */
  spanId: string;
  /** Header to send downstream. */
  traceparent: string;
}

export const childOf = (incoming: unknown, random: (bytes: number) => string = (n) => randomBytes(n).toString('hex')): TraceContext => {
  const match = typeof incoming === 'string' ? TRACEPARENT.exec(incoming.trim().toLowerCase()) : null;
  const valid = match && match[1] !== ZERO_TRACE && match[2] !== ZERO_SPAN;
  const traceId = valid ? match[1] : random(16);
  const flags = valid ? match[3] : '01';
  const spanId = random(8);
  return { traceId, spanId, traceparent: `00-${traceId}-${spanId}-${flags}` };
};

/** The caller's span id from a valid incoming `traceparent` (the parent of this adapter's span), if any. */
export const parentOf = (incoming: unknown): string | undefined => {
  const match = typeof incoming === 'string' ? TRACEPARENT.exec(incoming.trim().toLowerCase()) : null;
  return match && match[1] !== ZERO_TRACE && match[2] !== ZERO_SPAN ? match[2] : undefined;
};
