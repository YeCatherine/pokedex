import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ApiErrorFilter } from './api-error.filter';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ApiConfig } from './config';
import { API_CONFIG } from './tokens';
import { HealthController, PokedexController } from './pokedex/pokedex.controller';
import { PokeApiClient } from './upstream/pokeapi.client';
import { GraphQLController } from './graphql/graphql.controller';
import { GraphQLService } from './graphql/graphql.service';
import { AxiosUpstreamHttp, UPSTREAM_HTTP, UpstreamHttp } from './upstream/upstream-http';
import { FetchLike, SEARCH_FETCH, SearchClient } from './search/search.client';
import { DropsClient } from './drops/drops.client';
import { SearchStreamController } from './search/search-stream.controller';
import { ReadinessService } from './health/readiness';
import { CatalogueClient } from './catalogues/catalogue.client';
import { CataloguesController } from './catalogues/catalogues.controller';
import { ClientIds } from './catalogues/client-id';
import { OpsMetrics } from './ops/ops-metrics';
import { OpsController } from './ops/ops.controller';
import { AgentClient } from './agent/agent.client';
import { AgentController } from './agent/agent.controller';

@Module({})
export class AppModule {
  /** @param http transport override (tests inject a fake upstream) */
  static forRoot(config: ApiConfig, http: UpstreamHttp = new AxiosUpstreamHttp(), searchFetch: FetchLike = (url, init) => (globalThis as unknown as { fetch: FetchLike }).fetch(url, init)): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [
            { name: 'default', ttl: config.rateLimitWindowMs, limit: config.rateLimit },
            // GET /ops/summary is outside the client budget (an open Ops page polls it), so it has its own light limit.
            { name: 'ops', ttl: 60 * 1000, limit: config.opsRateLimit, skipIf: (context) => context.getClass() !== OpsController },
            // Each upload indexes a whole file in the search service: a tighter limit of its own.
            {
              name: 'upload',
              ttl: 60 * 1000,
              limit: config.catalogueUploadLimit,
              skipIf: (context) => context.getHandler() !== CataloguesController.prototype.upload
            }
          ],
          // One budget per client across all routes (the default keys per route),
          // because the limit exists to protect the shared upstream.
          generateKey: (_context, tracker, name) => `${name}:${tracker}`
        })
      ],
      controllers: [PokedexController, GraphQLController, HealthController, SearchStreamController, CataloguesController, OpsController, AgentController],
      providers: [
        { provide: API_CONFIG, useValue: config },
        { provide: UPSTREAM_HTTP, useValue: http },
        { provide: SEARCH_FETCH, useValue: searchFetch },
        { provide: OpsMetrics, useValue: new OpsMetrics() },
        { provide: ClientIds, useValue: new ClientIds(config.clientIdSecret) },
        PokeApiClient,
        SearchClient,
        CatalogueClient,
        AgentClient,
        DropsClient,
        ReadinessService,
        GraphQLService,
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_FILTER, useClass: ApiErrorFilter }
      ]
    };
  }
}
