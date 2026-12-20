import type { INestApplication } from '@nestjs/common';
import { request } from 'http';
import { createApp } from '../src/create-app';
import { loadConfig } from '../src/config';
import { BASE, FakeUpstream } from './fake-upstream';
import { plan, toolCall } from './agent-stream.fixtures';
import { service, sse } from './search-stream.fixtures';

/** A real socket: only a real connection can be closed by the browser halfway through. */
describe('POST /agent/stream when the browser goes away', () => {
  let app: INestApplication;
  afterEach(async () => app?.close());

  it('stops the request to the service, so the agent loop stops', async () => {
    const seen: { signal?: AbortSignal } = {};
    app = await createApp(loadConfig({ POKEAPI_UPSTREAM_URL: BASE, SEARCH_SERVICE_URL: 'http://search.test' }), new FakeUpstream(), service([sse('plan', plan), sse('tool_call', toolCall)], seen, true));
    await app.init();
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as { port: number };
    const browser = request({ host: '127.0.0.1', port, path: '/agent/stream', method: 'POST', headers: { 'content-type': 'application/json' } });
    const firstPiece = new Promise<void>((resolve) => browser.on('response', (res) => res.once('data', () => resolve())));
    browser.end(JSON.stringify({ q: 'compare the two fastest water types' }));
    await firstPiece;
    expect(seen.signal?.aborted).toBe(false);
    browser.destroy();
    for (let i = 0; i < 50 && !seen.signal?.aborted; i++) await new Promise((r) => setTimeout(r, 20));
    expect(seen.signal?.aborted).toBe(true);
  });
});
