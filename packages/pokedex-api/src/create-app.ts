import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from './app.module';
import { ApiConfig } from './config';
import { UpstreamHttp } from './upstream/upstream-http';

export async function createApp(config: ApiConfig, http?: UpstreamHttp): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(config, http), {
    logger: ['error', 'warn']
  });
  if (config.corsOrigins.length) {
    app.enableCors({ origin: config.corsOrigins, methods: ['GET'] });
  }
  return app;
}
