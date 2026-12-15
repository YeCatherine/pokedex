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

@Module({})
export class AppModule {
  /** @param http transport override (tests inject a fake upstream) */
  static forRoot(config: ApiConfig, http: UpstreamHttp = new AxiosUpstreamHttp()): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ ttl: config.rateLimitWindowMs, limit: config.rateLimit }],
          // One budget per client across all routes (the default keys per route),
          // because the limit exists to protect the shared upstream.
          generateKey: (_context, tracker, name) => `${name}:${tracker}`
        })
      ],
      controllers: [PokedexController, GraphQLController, HealthController],
      providers: [
        { provide: API_CONFIG, useValue: config },
        { provide: UPSTREAM_HTTP, useValue: http },
        PokeApiClient,
        GraphQLService,
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_FILTER, useClass: ApiErrorFilter }
      ]
    };
  }
}
