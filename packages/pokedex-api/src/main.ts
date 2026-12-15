import { createApp } from './create-app';
import { loadConfig } from './config';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.port, config.host);
  // eslint-disable-next-line no-console
  console.log(`pokedex-api on http://${config.host}:${config.port}/api/v2/ -> ${config.upstreamBaseUrl}`);
}

bootstrap();
