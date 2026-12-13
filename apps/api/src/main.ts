import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');

  // Serve the built React static assets from the same process.
  const webDist = resolve(__dirname, '../../web/dist');
  if (existsSync(webDist)) {
    app.useStaticAssets(webDist, { index: 'index.html' });
  }

  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, host);
  console.log(`alter-ego API listening on http://${host}:${port}`);
}

void bootstrap();
