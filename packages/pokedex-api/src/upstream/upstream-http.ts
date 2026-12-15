import axios from 'axios';

export interface UpstreamResponse {
  status: number;
  data: unknown;
  retryAfter?: string;
}

/** Transport used by the client; replaced by a fake in tests. */
export interface UpstreamHttp {
  get(url: string, timeoutMs: number): Promise<UpstreamResponse>;
}

/** Thrown by a transport when the request did not complete in time. */
export class UpstreamTimeoutError extends Error {
  constructor(url: string, timeoutMs: number) {
    super(`upstream request timed out after ${timeoutMs}ms: ${url}`);
  }
}

export const UPSTREAM_HTTP = Symbol('UPSTREAM_HTTP');

/** axios transport: never throws on HTTP status, only on network failure/timeout. */
export class AxiosUpstreamHttp implements UpstreamHttp {
  async get(url: string, timeoutMs: number): Promise<UpstreamResponse> {
    try {
      const res = await axios.get(url, {
        timeout: timeoutMs,
        validateStatus: () => true,
        responseType: 'json',
        transitional: { clarifyTimeoutError: true },
        headers: { Accept: 'application/json' }
      });
      return { status: res.status, data: res.data, retryAfter: res.headers['retry-after'] };
    } catch (error) {
      if (axios.isAxiosError(error) && (error.code === 'ETIMEDOUT' || error.code === 'ECONNABORTED')) {
        throw new UpstreamTimeoutError(url, timeoutMs);
      }
      throw error;
    }
  }
}
