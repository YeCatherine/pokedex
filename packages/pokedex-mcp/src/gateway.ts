/**
 * Where the tools get their data: the pokedex-api GraphQL gateway, through the
 * same typed client the web and mobile apps use (@pokedex/core). Tests and the
 * tool-use eval swap in the fixture gateway (fixtures.ts), which answers the
 * same documents from the 30 invented offline creatures.
 */
import { graphqlRequest, TypedDocumentString, type GraphQLResult } from '@pokedex/core';

export interface Gateway {
  request<TData, TVariables>(
    document: TypedDocumentString<TData, TVariables>,
    variables: TVariables
  ): Promise<GraphQLResult<TData>>;
}

/** The default gateway address: pokedex-api on its `pnpm dev` port. */
export const DEFAULT_GRAPHQL_URL = 'http://127.0.0.1:5204/graphql';

/** Calls the GraphQL gateway at `url`; each call gives up after `timeoutMs`. */
export const liveGateway = (url: string, { timeoutMs = 10_000 } = {}): Gateway => ({
  request: (document, variables) => graphqlRequest(url, document, variables, { signal: AbortSignal.timeout(timeoutMs) })
});

/** The operation name of a document ("query Ask(...)" gives "Ask"). */
export const operationName = (document: { toString(): string }): string =>
  /\b(?:query|mutation)\s+(\w+)/.exec(document.toString())?.[1] ?? '';

type Stat = { name: string; baseStat: number };

export interface CompareRow {
  id: number;
  name: string;
  height: number;
  weight: number;
  types: string[];
  stats: Stat[];
}

/**
 * Several creatures' stats in one request. Defined here, not in @pokedex/core,
 * because only the MCP server asks for it; the shape follows schema.graphql.
 */
export const COMPARE_STATS = new TypedDocumentString<{ pokemons: Array<CompareRow | null> }, { names: string[] }>(`
  query CompareStats($names: [String!]!) {
    pokemons(names: $names) {
      id
      name
      height
      weight
      types
      stats {
        name
        baseStat
      }
    }
  }
`);
