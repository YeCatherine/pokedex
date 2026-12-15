import { loadConfig } from '../src/config';
import { PokeApiClient, UpstreamError } from '../src/upstream/pokeapi.client';
import { UpstreamResponse, UpstreamTimeoutError } from '../src/upstream/upstream-http';
import { BASE, bodies, FakeUpstream } from './fake-upstream';

const config = (overrides: Record<string, string> = {}) =>
  loadConfig({ POKEAPI_UPSTREAM_URL: BASE, ...overrides });

const failure = async (promise: Promise<unknown>): Promise<UpstreamError> => {
  try {
    await promise;
  } catch (error) {
    return error as UpstreamError;
  }
  throw new Error('expected the request to fail');
};

describe('PokeApiClient', () => {
  it('returns the upstream body and serves repeats from cache', async () => {
    const fake = new FakeUpstream().on('pokemon/1', bodies.pokemon);
    const client = new PokeApiClient(config(), fake);
    await expect(client.fetch('pokemon', 'pokemon/1')).resolves.toEqual(bodies.pokemon);
    await expect(client.fetch('pokemon', 'pokemon/1')).resolves.toEqual(bodies.pokemon);
    expect(fake.calls).toEqual([`${BASE}pokemon/1`]);
  });

  it('does not cache when CACHE_TTL_MS is 0', async () => {
    const fake = new FakeUpstream().on('pokemon/1', bodies.pokemon);
    const client = new PokeApiClient(config({ CACHE_TTL_MS: '0' }), fake);
    await client.fetch('pokemon', 'pokemon/1');
    await client.fetch('pokemon', 'pokemon/1');
    expect(fake.calls).toHaveLength(2);
  });

  it('shares one upstream request between concurrent identical calls', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = new FakeUpstream().on('move/leaf-pounce', async () => {
      await gate;
      return { status: 200, data: bodies.move };
    });
    const client = new PokeApiClient(config(), fake);
    const both = Promise.all([client.fetch('move', 'move/leaf-pounce'), client.fetch('move', 'move/leaf-pounce')]);
    release();
    await expect(both).resolves.toEqual([bodies.move, bodies.move]);
    expect(fake.calls).toHaveLength(1);
  });

  it('passes the configured timeout to the transport and maps a timeout', async () => {
    const seen: number[] = [];
    const client = new PokeApiClient(config({ UPSTREAM_TIMEOUT_MS: '250' }), {
      get: async (url: string, timeoutMs: number) => {
        seen.push(timeoutMs);
        throw new UpstreamTimeoutError(url, timeoutMs);
      }
    });
    const error = await failure(client.fetch('pokemon', 'pokemon/1'));
    expect(seen).toEqual([250]);
    expect(error.kind).toBe('timeout');
    expect(error.message).toContain('250ms');
  });

  it('maps network failures to unavailable', async () => {
    const client = new PokeApiClient(config(), {
      get: async () => {
        throw new Error('ECONNREFUSED');
      }
    });
    expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('unavailable');
  });

  it.each([
    [404, 'not_found'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [301, 'unavailable']
  ])('maps upstream status %i to %s', async (status, kind) => {
    const fake = new FakeUpstream().on('pokemon/1', () => ({ status, data: {}, retryAfter: '30' }));
    const error = await failure(new PokeApiClient(config(), fake).fetch('pokemon', 'pokemon/1'));
    expect(error.kind).toBe(kind);
    if (kind === 'rate_limited') expect(error.retryAfter).toBe('30');
  });

  it('rejects malformed bodies and does not cache them', async () => {
    let body: unknown = '<html>maintenance</html>';
    const fake = new FakeUpstream().on('pokemon/1', () => ({ status: 200, data: body }));
    const client = new PokeApiClient(config(), fake);
    expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('malformed');
    body = bodies.pokemon;
    await expect(client.fetch('pokemon', 'pokemon/1')).resolves.toEqual(bodies.pokemon);
    expect(fake.calls).toHaveLength(2);
  });

  it('does not cache failures', async () => {
    let status = 503;
    const fake = new FakeUpstream().on('pokemon/1', () => ({ status, data: bodies.pokemon }));
    const client = new PokeApiClient(config(), fake);
    await failure(client.fetch('pokemon', 'pokemon/1'));
    status = 200;
    await expect(client.fetch('pokemon', 'pokemon/1')).resolves.toEqual(bodies.pokemon);
  });

  describe('when the upstream fails after the cache entry expired', () => {
    let now = 1_000_000;
    beforeEach(() => {
      now = 1_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
    });
    afterEach(() => jest.restoreAllMocks());

    const outages: Array<[string, () => UpstreamResponse | Promise<UpstreamResponse>]> = [
      ['answers 503', () => ({ status: 503, data: 'down' })],
      ['is unreachable', () => Promise.reject(new Error('ECONNREFUSED'))],
      ['times out', () => Promise.reject(new UpstreamTimeoutError(`${BASE}pokemon/1`, 20))],
      ['rate limits', () => ({ status: 429, data: '', retryAfter: '30' })]
    ];

    it.each(outages)('serves the last good body when upstream %s', async (_label, outage) => {
      let down = false;
      const fake = new FakeUpstream().on('pokemon/1', () =>
        down ? outage() : { status: 200, data: bodies.pokemon }
      );
      const client = new PokeApiClient(config({ CACHE_TTL_MS: '1000', CACHE_STALE_IF_ERROR_MS: '60000' }), fake);
      await client.fetch('pokemon', 'pokemon/1');
      now += 5000;
      down = true;
      await expect(client.fetch('pokemon', 'pokemon/1')).resolves.toEqual(bodies.pokemon);
      expect(fake.calls).toHaveLength(2); // the expired entry was refreshed first, not served blindly
    });

    it('fails once the stale window has passed', async () => {
      let down = false;
      const fake = new FakeUpstream().on('pokemon/1', () => (down ? { status: 503, data: 'down' } : { status: 200, data: bodies.pokemon }));
      const client = new PokeApiClient(config({ CACHE_TTL_MS: '1000', CACHE_STALE_IF_ERROR_MS: '60000' }), fake);
      await client.fetch('pokemon', 'pokemon/1');
      now += 1000 + 60000;
      down = true;
      expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('unavailable');
    });

    it('does not hide a 404 or a malformed body behind a stale copy', async () => {
      let answer: UpstreamResponse = { status: 200, data: bodies.pokemon };
      const fake = new FakeUpstream().on('pokemon/1', () => answer);
      const client = new PokeApiClient(config({ CACHE_TTL_MS: '1000', CACHE_STALE_IF_ERROR_MS: '60000' }), fake);
      await client.fetch('pokemon', 'pokemon/1');
      now += 5000;
      answer = { status: 404, data: 'Not Found' };
      expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('not_found');
      answer = { status: 200, data: { id: 1 } };
      expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('malformed');
    });
  });
});
