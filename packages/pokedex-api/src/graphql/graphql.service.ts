import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { WindowBudget } from '../budget';
import {
  buildSchema,
  execute,
  GraphQLError,
  GraphQLObjectType,
  GraphQLSchema,
  parse,
  specifiedRules,
  validate,
  type DocumentNode
} from 'graphql';
import { API_CONFIG } from '../tokens';
import type { ApiConfig } from '../config';
import { PokeApiClient } from '../upstream/pokeapi.client';
import { SearchClient } from '../search/search.client';
import { DropsClient } from '../drops/drops.client';
import { createLoaders } from './loaders';
import { formatError } from './errors';
import { estimateUpstreamReads, maxDepth, maxRootFields, maxUpstreamReads } from './limits';
import { GraphQLContext, resolvers } from './resolvers';

/** The SDL shipped next to this file (copied to dist/ by the build). */
export const SCHEMA_SDL = readFileSync(join(__dirname, 'schema.graphql'), 'utf8');

const buildExecutableSchema = (): GraphQLSchema => {
  const schema = buildSchema(SCHEMA_SDL);
  for (const [typeName, fields] of Object.entries(resolvers)) {
    const type = schema.getType(typeName) as GraphQLObjectType;
    for (const [fieldName, resolve] of Object.entries(fields)) {
      const field = type.getFields()[fieldName];
      if (!field) throw new Error(`Resolver for unknown field ${typeName}.${fieldName}`);
      field.resolve = resolve as never;
    }
  }
  return schema;
};

interface GraphQLRequest {
  query: string;
  variables?: Record<string, unknown>;
  operationName?: string;
}

const requestError = (errors: readonly GraphQLError[] | string): BadRequestException =>
  new BadRequestException({
    errors: typeof errors === 'string' ? [{ message: errors }] : errors.map((e) => ({ message: e.message, locations: e.locations }))
  });

/** A client spent its read budget; carries the seconds until it refills. */
export class ReadBudgetExceeded extends HttpException {
  constructor(
    readonly reads: number,
    readonly retryAfterSeconds: number
  ) {
    super(
      {
        errors: [
          {
            message: `Read budget exceeded: this query can cost up to ${reads} upstream reads. Try again in ${retryAfterSeconds}s or ask for fewer names or a smaller page.`
          }
        ]
      },
      HttpStatus.TOO_MANY_REQUESTS
    );
  }
}

const readRequest = (body: unknown): GraphQLRequest => {
  const request = (body ?? {}) as Record<string, unknown>;
  if (typeof request.query !== 'string' || !request.query.trim()) throw requestError('Send a JSON body with a `query` string');
  if (request.variables != null && (typeof request.variables !== 'object' || Array.isArray(request.variables))) {
    throw requestError('`variables` must be an object');
  }
  if (request.operationName != null && typeof request.operationName !== 'string') throw requestError('`operationName` must be a string');
  return request as unknown as GraphQLRequest;
};

/**
 * GraphQL over HTTP (POST, JSON): request errors (no query, syntax,
 * validation, variables) are 400 with `errors` only; executed operations
 * are 200 with `data` and, for failed fields, `errors`.
 */
@Injectable()
export class GraphQLService {
  private readonly logger = new Logger(GraphQLService.name);

  private readonly schema = buildExecutableSchema();

  /** Per-client budget of upstream reads, charged each query's worst-case estimate. */
  private readonly reads: WindowBudget;

  constructor(
    private readonly client: PokeApiClient,
    private readonly searchClient: SearchClient,
    private readonly dropsClient: DropsClient,
    @Inject(API_CONFIG) private readonly config: ApiConfig
  ) {
    this.reads = new WindowBudget(config.readBudget, config.rateLimitWindowMs);
  }

  /** @param client who pays: the address the request came from */
  async handle(body: unknown, client = 'anonymous', traceparent?: string): Promise<{ data?: unknown; errors?: unknown[] }> {
    const request = readRequest(body);
    let document: DocumentNode;
    try {
      document = parse(request.query);
    } catch (error) {
      throw requestError([error as GraphQLError]);
    }
    const invalid = validate(this.schema, document, [...specifiedRules, maxRootFields, maxDepth, maxUpstreamReads]);
    if (invalid.length) throw requestError(invalid);

    const cost = estimateUpstreamReads(this.schema, document, request.operationName);
    const spend = this.reads.take(client, cost);
    if (!spend.ok) throw new ReadBudgetExceeded(cost, spend.retryAfterSeconds);

    const context: GraphQLContext = {
      client: this.client,
      loaders: createLoaders(this.client, { maxBatchSize: this.config.graphqlBatchSize }),
      search: this.searchClient,
      drops: this.dropsClient,
      traceparent
    };
    const result = await execute({
      schema: this.schema,
      document,
      variableValues: request.variables,
      operationName: request.operationName,
      contextValue: context
    });
    if (!('data' in result)) throw requestError(result.errors ?? []);
    const log = (cause: unknown) => this.logger.error(cause instanceof Error ? cause.stack : String(cause));
    return result.errors?.length ? { data: result.data, errors: result.errors.map((e) => formatError(e, log)) } : { data: result.data };
  }
}
