import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import type { Claim, ClaimEvidence, DocumentSummary, SearchHit } from '@alter-ego/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_UPLOAD_BYTES } from '@alter-ego/storage';
import { AppModule } from '../src/app.module';
import { DocumentsService } from '../src/documents/documents.service';
import { RetrievalService } from '../src/retrieval/retrieval.service';
import { ownerContext } from '../src/authorization/authorization-context';

let app: INestApplication;
let server: Server;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alter-ego-mc-'));
  process.env.ALTER_EGO_DATA_DIR = dir;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  server = app.getHttpServer() as Server;
});

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

async function ownerId(): Promise<string> {
  const res = await request(server).get('/api/knowledge/owner');
  const body = res.body as { id: string };
  return body.id;
}

describe('knowledge endpoints (e2e)', () => {
  it('creates the owner, claims, and supersedes without losing history', async () => {
    const id = await ownerId();

    const create = await request(server).post('/api/knowledge/claims').send({
      subjectEntityId: id,
      field: 'notice_period',
      valueType: 'text',
      value: 'two months',
      sourceKind: 'owner_stated',
    });
    expect(create.status).toBe(201);
    const claimId = (create.body as Claim).id;

    await request(server)
      .post(`/api/knowledge/claims/${claimId}/decide`)
      .send({ decision: 'accepted' });

    const supersede = await request(server)
      .post(`/api/knowledge/claims/${claimId}/supersede`)
      .send({
        value: 'three months',
        valueType: 'text',
        sourceKind: 'owner_stated',
      });
    expect(supersede.status).toBe(201);
    const result = supersede.body as { superseded: Claim };
    expect(result.superseded.value).toBe('two months');
    expect(result.superseded.reviewState).toBe('superseded');

    const current = await request(server).get(
      `/api/knowledge/claims/current?subjectEntityId=${id}&field=notice_period`,
    );
    const currentClaims = current.body as Claim[];
    expect(currentClaims.map((c) => c.value)).toEqual(['three months']);
  });

  it('lets contradicting accepted claims coexist', async () => {
    const id = await ownerId();
    await request(server).post('/api/knowledge/claims').send({
      subjectEntityId: id,
      field: 'salary',
      valueType: 'money',
      value: '60000:EUR',
      sourceKind: 'extracted',
    });
    await request(server).post('/api/knowledge/claims').send({
      subjectEntityId: id,
      field: 'salary',
      valueType: 'money',
      value: '65000:EUR',
      sourceKind: 'owner_stated',
    });
    const claims = await request(server).get(`/api/knowledge/claims?subjectEntityId=${id}`);
    const salaries = (claims.body as Claim[]).filter((c) => c.field === 'salary');
    expect(salaries).toHaveLength(2);
  });

  it('rejects a claim whose value does not match its declared type', async () => {
    const id = await ownerId();
    const res = await request(server).post('/api/knowledge/claims').send({
      subjectEntityId: id,
      field: 'age',
      valueType: 'integer',
      value: 'not-a-number',
      sourceKind: 'owner_stated',
    });
    expect(res.status).toBe(400);
    expect((res.body as { code: string }).code).toBe('VALIDATION');
  });
});

describe('documents, search, and evidence (e2e)', () => {
  it('uploads, lists, searches, links evidence, and downloads a document', async () => {
    const upload = await request(server)
      .post('/api/documents/upload')
      .attach('file', Buffer.from('The notice period is three months per contract.'), {
        filename: 'contract.txt',
        contentType: 'text/plain',
      });
    expect(upload.status).toBe(201);
    const uploaded = upload.body as DocumentSummary;
    expect(uploaded.relativePath).toBe('contract.txt');
    expect(uploaded.passageCount).toBeGreaterThan(0);

    const files = await request(server).get('/api/documents');
    const fileList = files.body as Array<{ id: string; relativePath: string }>;
    expect(fileList).toHaveLength(1);
    expect(fileList[0]?.relativePath).toBe('contract.txt');

    const search = await request(server).get('/api/search').query({ q: 'notice' });
    expect(search.status).toBe(200);
    const hits = search.body as SearchHit[];
    expect(hits.length).toBeGreaterThan(0);
    const hit = hits[0] as SearchHit;
    expect(hit.relativePath).toBe('contract.txt');
    expect(hit.versionNo).toBe(1);

    const claim = await request(server)
      .post('/api/knowledge/claims')
      .send({
        subjectEntityId: await ownerId(),
        field: 'notice_period',
        valueType: 'text',
        value: 'three months',
        sourceKind: 'extracted',
      });
    const claimId = (claim.body as Claim).id;
    await request(server)
      .post(`/api/knowledge/claims/${claimId}/evidence/passage`)
      .send({ passageId: hit.passageId, role: 'supports' });

    const evidence = await request(server).get(`/api/knowledge/claims/${claimId}/evidence`);
    const evidenceList = evidence.body as ClaimEvidence[];
    expect(evidenceList).toHaveLength(1);
    expect(evidenceList[0]?.role).toBe('supports');
    expect(evidenceList[0]?.passage?.relativePath).toBe('contract.txt');

    const download = await request(server).get(`/api/documents/${fileList[0]?.id}/download`);
    expect(download.status).toBe(200);
    expect(download.text).toContain('notice period');
  });

  it('removes a deleted file from search results', async () => {
    const upload = await request(server)
      .post('/api/documents/upload')
      .attach('file', Buffer.from('A zephyr is a soft gentle breeze.'), {
        filename: 'deleteme.txt',
        contentType: 'text/plain',
      });
    const vaultFileId = (upload.body as DocumentSummary).vaultFileId;

    const before = await request(server).get('/api/search').query({ q: 'zephyr' });
    expect(before.body as SearchHit[]).toHaveLength(1);

    const del = await request(server).delete(`/api/documents/${vaultFileId}`);
    expect(del.status).toBe(200);

    const after = await request(server).get('/api/search').query({ q: 'zephyr' });
    expect(after.body as SearchHit[]).toHaveLength(0);
  });

  it('rejects path traversal, unsupported types, and oversized uploads', async () => {
    const docs = app.get(DocumentsService);

    await expect(
      docs.upload(ownerContext('test'), {
        fileName: '../../etc/passwd',
        mimeType: 'text/plain',
        content: Buffer.from('x'),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });

    await expect(
      docs.upload(ownerContext('test'), {
        fileName: 'photo.png',
        mimeType: 'image/png',
        content: Buffer.from('x'),
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });

    const big = Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x61);
    await expect(
      docs.upload(ownerContext('test'), {
        fileName: 'big.txt',
        mimeType: 'text/plain',
        content: big,
      }),
    ).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });
});

describe('authorization and capability honesty', () => {
  it('denies a worker principal and reports vector search as unavailable', () => {
    const retrieval = app.get(RetrievalService);
    expect(() => retrieval.search({ principal: 'worker', purpose: 'test' }, 'anything')).toThrow(
      /PERMISSION_DENIED|owner principal/,
    );

    const capability = retrieval.vectorCapability();
    expect(capability.available).toBe(false);
    expect(capability.reason).toMatch(/embedding|embedder/i);
  });
});
