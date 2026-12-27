/** Command-line options for the server (see cli.ts). */
import { DEFAULT_GRAPHQL_URL } from './gateway';

export interface Options {
  fixtures: boolean;
  http: boolean;
  port: number;
  url: string;
}

export function parseArgs(argv: string[], env: Record<string, string | undefined> = process.env): Options {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const port = Number(value('--port') ?? env.POKEDEX_MCP_PORT ?? 7260);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port: not a port: ${value('--port')}`);
  return {
    fixtures: argv.includes('--fixtures') || env.POKEDEX_MCP_FIXTURES === '1',
    http: argv.includes('--http'),
    port,
    url: value('--gateway') ?? env.POKEDEX_GRAPHQL_URL ?? DEFAULT_GRAPHQL_URL
  };
}
