import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from './app.module';
import { ApiConfig } from './config';
import { UpstreamHttp } from './upstream/upstream-http';
import type { FetchLike } from './search/search.client';
import { catalogueBody } from './catalogues/upload-body';

export async function createApp(config: ApiConfig, http?: UpstreamHttp, searchFetch?: FetchLike): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(config, http, searchFetch), {
    logger: ['error', 'warn']
  });
  if (config.corsOrigins.length) {
    // GET for the REST routes, POST (with a JSON body, so a preflight) for /graphql.
    app.enableCors({ origin: config.corsOrigins, methods: ['GET', 'POST'], allowedHeaders: ['content-type', 'traceparent'], maxAge: 600 });
  }
  // Uploads carry a whole file: their own body limit, after CORS so a 413 is readable in the browser.
  app.use('/catalogues', catalogueBody(2 * config.catalogueMaxBytes + 64_000));
  return app;
}
