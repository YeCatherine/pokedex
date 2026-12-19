import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import type { FetchLike } from '../src/search/search.client';
import { BASE, FakeUpstream } from './fake-upstream';

const NEARBY = /* GraphQL */ `
  query Nearby($lat: Float!, $lng: Float!) {
    dropsNearby(lat: $lat, lng: $lng) {
      now
      drops { id speciesId species distanceM direction inRange expiresAt }
      traceId
    }
  }
`;
const CATCH = /* GraphQL */ `
  mutation Catch($dropId: String!, $lat: Float!, $lng: Float!, $device: String!) {
    catchDrop(dropId: $dropId, lat: $lat, lng: $lng, device: $device) { caught species speciesId reason traceId }
  }
`;
const DROP = '891f1d48947ffff-2000000-2';
const DEVICE = 'device-token-0123456789';

describe('Drops nearby (proxied to the drops service)', () => {
  let app: INestApplication;
  let sent: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }>;

  const service: FetchLike = async (url, init) => {
    sent.push({ url, method: init.method, headers: init.headers, body: init.body });
    if (url.includes('/drops?')) {
      return {
        status: 200,
        json: async () => ({
          now: 1800000000,
          drops: [{ id: DROP, species_id: 8, species: 'tidewhisk', lat: 52.5194, lng: 13.4044, expires_at: 1800000900, distance_m: 83, direction: 'south-west', in_range: false }],
          trace_id: init.headers.traceparent.split('-')[1]
        })
      };
    }
    const body = JSON.parse(init.body ?? '{}');
    return body.lat === 52.5194
      ? { status: 200, json: async () => ({ caught: true, species: 'tidewhisk', species_id: 8, trace_id: 'a'.repeat(32) }) }
      : { status: 409, json: async () => ({ caught: false, reason: 'out-of-range', trace_id: 'b'.repeat(32) }) };
  };

  const gql = async (query: string, variables: Record<string, unknown>) => {
    const res = await inject(app.getHttpAdapter().getInstance(), {
      method: 'POST',
      url: '/graphql',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ query, variables })
    });
    return res.json();
  };

  beforeEach(async () => {
    sent = [];
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, DROPS_SERVICE_URL: 'http://drops.test/' }), new FakeUpstream(), service);
    await app.init();
  });
  afterEach(async () => app?.close());

  it('lists drops nearest first with distance and direction in words', async () => {
    const body = await gql(NEARBY, { lat: 52.52, lng: 13.405 });
    expect(body.data.dropsNearby.drops[0]).toEqual({
      id: DROP,
      speciesId: 8,
      species: 'tidewhisk',
      distanceM: 83,
      direction: 'south-west',
      inRange: false,
      expiresAt: 1800000900
    });
    expect(sent[0]).toMatchObject({ url: 'http://drops.test/drops?lat=52.52&lng=13.405', method: 'GET' });
    expect(sent[0].body).toBeUndefined();
  });

  it('catches through a mutation and reports the reason when the service refuses', async () => {
    const ok = await gql(CATCH, { dropId: DROP, lat: 52.5194, lng: 13.4044, device: DEVICE });
    expect(ok.data.catchDrop).toMatchObject({ caught: true, species: 'tidewhisk', speciesId: 8, reason: null });
    expect(sent[0]).toMatchObject({ url: 'http://drops.test/catch', method: 'POST' });
    expect(sent[0].headers['x-device']).toBe(DEVICE);

    const far = await gql(CATCH, { dropId: DROP, lat: 52.6, lng: 13.4044, device: DEVICE });
    expect(far.data.catchDrop).toMatchObject({ caught: false, reason: 'out-of-range' });
  });

  it('rejects bad input before calling the service', async () => {
    const outside = await gql(NEARBY, { lat: 91, lng: 0 });
    expect(outside.errors[0].extensions.code).toBe('BAD_USER_INPUT');
    const forged = await gql(CATCH, { dropId: 'x', lat: 52.5, lng: 13.4, device: DEVICE });
    expect(forged.errors[0].extensions.code).toBe('BAD_USER_INPUT');
    const shortDevice = await gql(CATCH, { dropId: DROP, lat: 52.5, lng: 13.4, device: 'short' });
    expect(shortDevice.errors[0].extensions.code).toBe('BAD_USER_INPUT');
    expect(sent).toHaveLength(0);
  });

  it('is off when no drops service is configured', async () => {
    await app.close();
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE }), new FakeUpstream(), service);
    await app.init();
    const body = await gql(NEARBY, { lat: 52.52, lng: 13.405 });
    expect(body.errors[0].extensions.code).toBe('DROPS_UNAVAILABLE');
  });
});
