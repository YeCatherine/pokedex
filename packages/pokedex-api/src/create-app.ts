import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ApiConfig } from './config';
import { UpstreamHttp } from './upstream/upstream-http';
import type { FetchLike } from './search/search.client';
import { catalogueBody, jsonNotYetParsed } from './catalogues/upload-body';
import { CLIENT_HEADER } from './catalogues/client-id';
import { OpsMetrics, routeOf } from './ops/ops-metrics';

export async function createApp(config: ApiConfig, http?: UpstreamHttp, searchFetch?: FetchLike): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config, http, searchFetch), {
    logger: ['error', 'warn']
  });
  // Behind nginx every request comes from the proxy: take the client address from the hops it adds.
  (app.getHttpAdapter().getInstance() as { set(setting: string, value: unknown): void }).set('trust proxy', config.trustProxyHops);
  if (config.corsOrigins.length) {
    // GET for the REST routes, POST (with a JSON body, so a preflight) for /graphql.
    // The catalogue client id travels both ways in its own header.
    app.enableCors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST'],
      allowedHeaders: ['content-type', 'traceparent', CLIENT_HEADER],
      exposedHeaders: [CLIENT_HEADER],
      maxAge: 600
    });
  }
  // Every counted request, when its response ends (streams included), for GET /ops/summary.
  const metrics = app.get(OpsMetrics);
  app.use((req: { path: string }, res: { statusCode: number; on(event: string, fn: () => void): void }, next: () => void) => {
    const route = routeOf(req.path);
    if (route) {
      const started = process.hrtime.bigint();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        metrics.request(route, res.statusCode, Number(process.hrtime.bigint() - started) / 1e6);
      };
      res.on('finish', finish);
      res.on('close', finish);
    }
    next();
  });
  // Uploads carry a whole file: their own body limit, after CORS so a 413 is readable in the browser.
  app.use('/catalogues', catalogueBody(2 * config.catalogueMaxBytes + 64_000));
  // The app-wide JSON parser, after it: Nest's default one would read an upload a second time.
  // Nest sees a jsonParser in place and only adds its urlencoded parser at init.
  app.useBodyParser('json', { type: jsonNotYetParsed });
  return app;
}
