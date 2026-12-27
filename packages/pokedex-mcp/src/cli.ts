/**
 * Starts the Pokédex MCP server.
 *
 *   vite-node src/cli.ts                      stdio, live gateway (POKEDEX_GRAPHQL_URL or :5204)
 *   vite-node src/cli.ts -- --fixtures        stdio, the 30 offline fixture creatures
 *   vite-node src/cli.ts -- --http --port 7260
 *
 * On stdio, stdout carries only protocol messages; logs go to stderr.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { fixtureGateway } from './fixtures';
import { liveGateway } from './gateway';
import { parseArgs } from './options';
import { startHttp } from './http';
import { createPokedexServer } from './server';

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const gateway = options.fixtures ? fixtureGateway() : liveGateway(options.url);
  const source = options.fixtures ? 'fixtures (30 invented creatures)' : options.url;
  const newServer = () => createPokedexServer({ gateway });
  if (options.http) {
    const handle = await startHttp(newServer, { port: options.port });
    console.error(`pokedex-mcp: Streamable HTTP on ${handle.url}, data from ${source}`);
    const stop = () => void handle.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } else {
    await newServer().connect(new StdioServerTransport());
    console.error(`pokedex-mcp: stdio, data from ${source}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
