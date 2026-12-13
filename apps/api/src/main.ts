import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppModule } from './app.module';
import { BootstrapSecretService } from './auth/bootstrap-secret';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

/**
 * Enforces loopback-only binding. The local web UI is served on the loopback
 * interface; binding to a public or network interface is not part of this
 * deployment mode and would let any process on the network reach the API.
 */
function resolveHost(raw: string | undefined): string {
  const host = raw ?? '127.0.0.1';
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `refusing to bind to non-loopback host "${host}": alter-ego serves its local UI on 127.0.0.1 only`,
    );
  }
  return host;
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.disable('x-powered-by');

  // Serve the built React static assets from the same process. The API global
  // prefix (`/api`) is registered on the Nest router, which takes precedence
  // over static files; the static layer only serves the UI bundle and never
  // resolves an `/api/*` path to `index.html`.
  const webDist = resolve(__dirname, '../../web/dist');
  if (existsSync(webDist)) {
    app.useStaticAssets(webDist, { index: 'index.html' });
  }

  const host = resolveHost(process.env.HOST);
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, host);
  console.log(`alter-ego API listening on http://${host}:${port}`);

  // On a fresh first launch, surface the one-time bootstrap secret to the
  // console (and it is also written to a 0600 file in the data directory) so a
  // local CLI can complete setup without a browser Origin. It is invalidated
  // once setup succeeds.
  const bootstrap = app.get(BootstrapSecretService);
  const secret = bootstrap.secretForConsole;
  if (secret) {
    console.log(
      `alter-ego first-launch bootstrap secret (also in ${bootstrap.filePath}): ${secret}`,
    );
  }
}

void bootstrap();
