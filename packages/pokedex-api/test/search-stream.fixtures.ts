import { ReadableStream } from 'stream/web';
import { TextEncoder } from 'util';
import type { FetchLike } from '../src/search/search.client';

export const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

export const hits = (traceId: string) => ({
  query: 'fast water creatures',
  parsed: { text: '', names: [], types: ['water'], move: null, ability: null, min_stats: { speed: 75 }, sort_by: null, evolves_from: null, evolves_into: null, evolves_with_item: false },
  hits: [{ id: 7, name: 'tidewhisk', score: 0.03, why: ['matches the filter'] }],
  facets: { water: 3 },
  timings_ms: {},
  answer: null,
  answer_status: 'pending',
  trace_id: traceId
});

export const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** A service stream that sends each piece after its delay (ms), like a model writing slowly. */
export const timedService = (steps: [number, string][]): FetchLike =>
  async (_url, init) => {
    const encoder = new TextEncoder();
    let i = 0;
    let aborted = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        (init.signal as unknown as { addEventListener(type: string, fn: () => void): void }).addEventListener('abort', () => {
          aborted = true;
          try {
            controller.error(new Error('aborted'));
          } catch {
            // already closed
          }
        });
      },
      async pull(controller) {
        if (i >= steps.length) return controller.close();
        const [delay, text] = steps[i++];
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (!aborted) controller.enqueue(encoder.encode(text));
      }
    });
    return { status: 200, json: async () => ({}), body: body as never };
  };

/** A service stream sent in small byte pieces; `hold` leaves it open after the given pieces. */
export const service = (pieces: string[], seen: { signal?: AbortSignal; headers?: Record<string, string>; body?: unknown }, hold = false): FetchLike =>
  async (_url, init) => {
    seen.signal = init.signal;
    seen.headers = init.headers;
    seen.body = JSON.parse(init.body ?? '{}');
    const bytes = new TextEncoder().encode(pieces.join(''));
    let at = 0;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // Like fetch: aborting the request errors its body.
        (init.signal as unknown as { addEventListener(type: string, fn: () => void): void }).addEventListener('abort', () => {
          try {
            controller.error(new Error('aborted'));
          } catch {
            // already closed: the whole answer was sent
          }
        });
      },
      pull(controller) {
        if (at < bytes.length) {
          controller.enqueue(bytes.slice(at, at + 9));
          at += 9;
        } else if (!hold) controller.close();
        else return new Promise(() => undefined);
      }
    });
    return { status: 200, json: async () => ({}), body: body as never };
  };

