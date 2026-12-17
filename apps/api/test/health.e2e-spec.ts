import { appVersion } from '@alter-ego/shared';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { HealthReport } from '@alter-ego/shared';
import type { Server } from 'node:http';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';

describe('health endpoint (e2e)', () => {
  let app: INestApplication;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'alter-ego-e2e-'));
    process.env.ALTER_EGO_DATA_DIR = dir;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.ALTER_EGO_DATA_DIR;
  });

  it('reports real capability status without fake completion', async () => {
    const server = app.getHttpServer() as Server;
    const res = await request(server).get('/api/health');
    expect(res.status).toBe(200);

    const body = res.body as HealthReport;
    expect(body.status).toBe('ok');
    expect(body.version).toBe(appVersion);

    // Real, honest status: storage and search work; unimplemented capabilities
    // are reported unavailable rather than faked as complete.
    expect(body.capabilities.database.available).toBe(true);
    expect(body.capabilities.fullTextSearch.available).toBe(true);
    expect(body.capabilities.vectorSearch.available).toBe(true);
    expect(body.capabilities.provider.available).toBe(false);
    expect(body.capabilities.browser.available).toBe(false);
    expect(body.setup.migrationsApplied).toBeGreaterThanOrEqual(1);
  });
});
