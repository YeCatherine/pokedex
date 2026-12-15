import axios from 'axios';
import { AxiosUpstreamHttp, UpstreamTimeoutError } from '../src/upstream/upstream-http';

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return { __esModule: true, default: { get: jest.fn(), isAxiosError: actual.isAxiosError } };
});

const get = axios.get as jest.Mock;

describe('AxiosUpstreamHttp', () => {
  it('requests with the timeout and never throws on HTTP status', async () => {
    get.mockResolvedValue({ status: 429, data: { detail: 'slow down' }, headers: { 'retry-after': '12' } });
    const res = await new AxiosUpstreamHttp().get('http://upstream.test/x', 1234);
    expect(res).toEqual({ status: 429, data: { detail: 'slow down' }, retryAfter: '12' });
    const options = get.mock.calls[0][1];
    expect(options.timeout).toBe(1234);
    expect(options.validateStatus(500)).toBe(true);
  });

  it.each(['ETIMEDOUT', 'ECONNABORTED'])('turns axios %s into UpstreamTimeoutError', async (code) => {
    get.mockRejectedValue(Object.assign(new Error('timeout'), { isAxiosError: true, code }));
    await expect(new AxiosUpstreamHttp().get('http://upstream.test/x', 10)).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });

  it('rethrows other network errors', async () => {
    get.mockRejectedValue(Object.assign(new Error('refused'), { isAxiosError: true, code: 'ECONNREFUSED' }));
    await expect(new AxiosUpstreamHttp().get('http://upstream.test/x', 10)).rejects.toThrow('refused');
  });
});
