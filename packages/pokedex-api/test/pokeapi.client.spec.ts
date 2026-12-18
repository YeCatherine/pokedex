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

    const STALE = { CACHE_TTL_MS: '1000', CACHE_STALE_IF_ERROR_MS: '60000' };

    it('says when an answer is stale, and how old it is', async () => {
      let down = false;
      const fake = new FakeUpstream().on('pokemon/1', () => (down ? { status: 503, data: 'down' } : { status: 200, data: bodies.pokemon }));
      const client = new PokeApiClient(config(STALE), fake);
      await expect(client.read('pokemon', 'pokemon/1')).resolves.toEqual({ data: bodies.pokemon, stale: false });
      now += 5400;
      down = true;
      await expect(client.read('pokemon', 'pokemon/1')).resolves.toEqual({ data: bodies.pokemon, stale: true, ageSeconds: 5 });
    });

    it('answers with the stale copy after the soft timeout instead of waiting for a hanging upstream', async () => {
      let hang = false;
      let release: (r: UpstreamResponse) => void = () => undefined;
      const fresh = { ...bodies.pokemon, name: 'refreshed' };
      const fake = new FakeUpstream().on('pokemon/1', () =>
        hang ? new Promise<UpstreamResponse>((resolve) => (release = resolve)) : { status: 200, data: bodies.pokemon }
      );
      const client = new PokeApiClient(config({ ...STALE, UPSTREAM_TIMEOUT_MS: '60000', UPSTREAM_STALE_TIMEOUT_MS: '50' }), fake);
      await client.fetch('pokemon', 'pokemon/1');
      now += 5000;
      hang = true;
      const started = process.hrtime.bigint();
      await expect(client.read('pokemon', 'pokemon/1')).resolves.toMatchObject({ data: bodies.pokemon, stale: true });
      expect(Number(process.hrtime.bigint() - started) / 1e6).toBeLessThan(1000);
      // The refresh carries on in the background; when it lands, the next read is fresh.
      release({ status: 200, data: fresh });
      await new Promise((resolve) => setImmediate(resolve));
      await expect(client.read('pokemon', 'pokemon/1')).resolves.toEqual({ data: fresh, stale: false });
      expect(fake.calls).toHaveLength(2);
    });

    it('serves the stale copy without asking upstream again during the failure backoff', async () => {
      let down = false;
      const fake = new FakeUpstream().on('pokemon/1', () => (down ? { status: 503, data: 'down' } : { status: 200, data: bodies.pokemon }));
      const client = new PokeApiClient(config({ ...STALE, UPSTREAM_FAILURE_BACKOFF_MS: '10000' }), fake);
      await client.fetch('pokemon', 'pokemon/1');
      now += 5000;
      down = true;
      await client.read('pokemon', 'pokemon/1'); // fails upstream, starts the backoff
      expect(fake.calls).toHaveLength(2);
      now += 9000;
      await expect(client.read('pokemon', 'pokemon/1')).resolves.toMatchObject({ stale: true });
      expect(fake.calls).toHaveLength(2);
      now += 1000;
      down = false;
      await expect(client.read('pokemon', 'pokemon/1')).resolves.toEqual({ data: bodies.pokemon, stale: false });
      expect(fake.calls).toHaveLength(3);
    });

    it('keeps asking upstream during the backoff when there is no stale copy', async () => {
      const fake = new FakeUpstream().on('pokemon/1', () => ({ status: 503, data: 'down' }));
      const client = new PokeApiClient(config(STALE), fake);
      expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('unavailable');
      expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('unavailable');
      expect(fake.calls).toHaveLength(2); // no stale copy: the backoff does not swallow requests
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
      now += 60_000; // past NOT_FOUND_TTL_MS, so the 404 is no longer remembered
      answer = { status: 200, data: { id: 1 } };
      expect((await failure(client.fetch('pokemon', 'pokemon/1'))).kind).toBe('malformed');
    });

    it('remembers a 404 for NOT_FOUND_TTL_MS, then asks again', async () => {
      const fake = new FakeUpstream();
      const client = new PokeApiClient(config({ NOT_FOUND_TTL_MS: '30000' }), fake);
      expect((await failure(client.fetch('pokemon', 'pokemon/missing'))).kind).toBe('not_found');
      expect((await failure(client.fetch('pokemon', 'pokemon/missing'))).kind).toBe('not_found');
      expect(fake.calls).toHaveLength(1);
      now += 30_000;
      await failure(client.fetch('pokemon', 'pokemon/missing'));
      expect(fake.calls).toHaveLength(2);
    });
  });
});
