import { request as httpRequest, createServer, type Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fixtureGateway } from './fixtures';
import { DEFAULT_GRAPHQL_URL, liveGateway, operationName } from './gateway';
import { startHttp, type HttpHandle } from './http';
import { parseArgs } from './options';
import { createPokedexServer } from './server';

// Ports from this lane's range (7260-7269), away from the default 7260.
const MCP_PORT = 7269;
const GATEWAY_PORT = 7268;

type Result = { isError?: boolean; structuredContent?: Record<string, unknown>; content: { text?: string }[] };

describe('Streamable HTTP transport', () => {
  let handle: HttpHandle;
  beforeAll(async () => {
    handle = await startHttp(() => createPokedexServer({ gateway: fixtureGateway() }), { port: MCP_PORT });
  });
  afterAll(() => handle.close());

  it('serves the tools to a client over HTTP with a session', async () => {
    const client = new Client({ name: 'http-test', version: '0.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(handle.url));
    await client.connect(transport);
    expect(transport.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(5);
    const r = (await client.callTool({ name: 'get_species', arguments: { name: 'fernlynx' } })) as Result;
    expect(r.structuredContent!.id).toBe(1);
    await transport.terminateSession();
    await client.close();
  });

  const raw = (path: string, init: { method?: string; host?: string; body?: string } = {}) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: MCP_PORT,
          path,
          method: init.method ?? 'POST',
          headers: {
            host: init.host ?? `127.0.0.1:${MCP_PORT}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream'
          }
        },
        (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        }
      );
      req.on('error', reject);
      req.end(init.body);
    });

  const initialize = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '0' } }
  });

  it('refuses a request whose Host is not this server (DNS rebinding)', async () => {
    const r = await raw('/mcp', { host: `evil.example:${MCP_PORT}`, body: initialize });
    expect(r.status).toBe(403);
  });

  it('refuses a call without a session, an unknown path and other methods', async () => {
    const call = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect((await raw('/mcp', { body: call })).status).toBe(400);
    expect((await raw('/other', { body: initialize })).status).toBe(404);
    expect((await raw('/mcp', { method: 'PUT', body: initialize })).status).toBe(405);
    expect((await raw('/mcp', { method: 'GET' })).status).toBe(400);
    expect((await raw('/mcp', { body: '{not json' })).status).toBe(400);
  });
});

describe('live gateway', () => {
  let gateway: Server;
  const seen: { query: string; variables: Record<string, unknown> }[] = [];
  beforeAll(async () => {
    gateway = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push(JSON.parse(body));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: { pokemon: null } }));
      });
    });
    await new Promise<void>((r) => gateway.listen(GATEWAY_PORT, '127.0.0.1', r));
  });
  afterAll(() => new Promise<void>((r) => gateway.close(() => r())));

  const connect = async (url: string) => {
    const client = new Client({ name: 'live-test', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([createPokedexServer({ gateway: liveGateway(url) }).connect(a), client.connect(b)]);
    return client;
  };

  it('sends the typed PokemonDetail query from @pokedex/core to the gateway', async () => {
    const client = await connect(`http://127.0.0.1:${GATEWAY_PORT}/graphql`);
    const r = (await client.callTool({ name: 'get_species', arguments: { name: 'Pikachu' } })) as Result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe('No creature named "Pikachu".');
    expect(operationName(seen.at(-1)!.query)).toBe('PokemonDetail');
    expect(seen.at(-1)!.variables).toEqual({ name: 'pikachu' });
  });

  it('turns an unreachable gateway into a tool error', async () => {
    const client = await connect('http://127.0.0.1:1/graphql');
    const r = (await client.callTool({ name: 'search_creatures', arguments: { query: 'water' } })) as Result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/^network: /);
  });
});

describe('options', () => {
  it('defaults to stdio, the live gateway and port 7260', () => {
    expect(parseArgs([], {})).toEqual({ fixtures: false, http: false, port: 7260, url: DEFAULT_GRAPHQL_URL });
  });
  it('reads flags and environment', () => {
    expect(parseArgs(['--http', '--port', '7261', '--fixtures'], {})).toMatchObject({
      http: true,
      port: 7261,
      fixtures: true
    });
    expect(parseArgs([], { POKEDEX_GRAPHQL_URL: 'http://x/graphql', POKEDEX_MCP_FIXTURES: '1' })).toMatchObject({
      url: 'http://x/graphql',
      fixtures: true
    });
    expect(() => parseArgs(['--port', 'abc'], {})).toThrow(/not a port/);
  });
  it('names the document a fixture gateway cannot answer', async () => {
    const r = await fixtureGateway().request({ toString: () => '{ species { totalCount } }' } as never, {});
    expect(r.errors[0].message).toBe('fixtures cannot answer this document');
  });
});
