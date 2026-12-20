import type { INestApplication } from '@nestjs/common';
import { request } from 'http';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import { BASE, FakeUpstream } from './fake-upstream';
import { TRACE, hits, service, sse } from './search-stream.fixtures';

/**
 * A real socket (not an injected request): only a real connection can be
 * closed by the browser halfway through. Kept in its own file because an
 * injected request and a listening server in one module interfere.
 */
describe('POST /search/stream when the browser goes away', () => {
  let app: INestApplication;
  const start = async (fetch: Parameters<typeof createApp>[2]) => {
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, SEARCH_SERVICE_URL: 'http://search.test' }), new FakeUpstream(), fetch);
    await app.init();
  };

  afterEach(async () => app?.close());

  it('stops the request to the service when the browser goes away', async () => {
    const seen: { signal?: AbortSignal } = {};
    await start(service([sse('hits', hits(TRACE)), sse('delta', { text: 'tide' })], seen, true));
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as { port: number };
    // A browser that reads the first event, then closes the tab.
    const browser = request({ host: '127.0.0.1', port, path: '/search/stream', method: 'POST', headers: { 'content-type': 'application/json' } });
    const firstPiece = new Promise<void>((resolve) => browser.on('response', (res) => res.once('data', () => resolve())));
    browser.end(JSON.stringify({ q: 'fast water creatures' }));
    await firstPiece;
    expect(seen.signal?.aborted).toBe(false);
    browser.destroy();
    for (let i = 0; i < 50 && !seen.signal?.aborted; i++) await new Promise((r) => setTimeout(r, 20));
    expect(seen.signal?.aborted).toBe(true);
  });
});
