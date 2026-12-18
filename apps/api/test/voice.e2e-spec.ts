import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import http from 'node:http';
import request from 'supertest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AuthSession,
  SpeakingSettings,
  SpeechSettings,
  VoiceStatus,
  VoiceTranscribeResult,
} from '@alter-ego/shared';
import { AppModule } from '../src/app.module';
import { setupOwner, TEST_PASSPHRASE } from './auth.helpers';
import { TRANSCRIBER, VOICE_TEMP_DIR } from '../src/voice/voice.service';
import { MAX_VOICE_AUDIO_BYTES } from '../src/voice/media';
import type { Transcriber } from '../src/voice/transcriber';

class FakeTranscriber implements Transcriber {
  statusValue: VoiceStatus = {
    available: false,
    reason: 'whisper model not configured for this test',
  };
  result: string | Error = 'hello from the local whisper';
  audioPaths: string[] = [];

  status(): VoiceStatus {
    return this.statusValue;
  }

  transcribe(audioPath: string): Promise<string> {
    this.audioPaths.push(audioPath);
    if (this.result instanceof Error) {
      return Promise.reject(this.result);
    }
    return Promise.resolve(this.result);
  }
}

function sessionCookie(res: request.Response): string {
  const headers = res.headers as Record<string, string | string[] | undefined>;
  const raw = headers['set-cookie'];
  const parts = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const session = parts.find((part) => part.startsWith('alter_ego_session='));
  if (!session) {
    throw new Error('session cookie missing from response');
  }
  const value = session.split(';')[0];
  if (!value) {
    throw new Error('session cookie malformed');
  }
  return value;
}

let app: INestApplication;
let server: Server;
let origin: string;
let dataDir: string;
let tempDir: string;
let transcriber: FakeTranscriber;
let owner: { agent: ReturnType<typeof request.agent>; csrfToken: string };

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'alter-ego-voice-data-'));
  tempDir = mkdtempSync(join(tmpdir(), 'alter-ego-voice-audio-'));
  process.env.ALTER_EGO_DATA_DIR = dataDir;
  transcriber = new FakeTranscriber();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(TRANSCRIBER)
    .useValue(transcriber)
    .overrideProvider(VOICE_TEMP_DIR)
    .useValue(tempDir)
    .compile();

  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  server = app.getHttpServer() as Server;
  await app.listen(0, '127.0.0.1');
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  owner = await setupOwner(server, origin);
});

afterAll(async () => {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(tempDir, { recursive: true, force: true });
  delete process.env.ALTER_EGO_DATA_DIR;
});

function rawOversizedPost(): Promise<{ status: number; body: { code?: string } }> {
  return new Promise((resolve, reject) => {
    void (async () => {
      const signin = await request(server)
        .post('/api/auth/signin')
        .set('Origin', origin)
        .send({ passphrase: TEST_PASSPHRASE });
      const cookie = sessionCookie(signin);
      const csrf = (signin.body as AuthSession).csrfToken;
      const port = (server.address() as AddressInfo).port;

      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/voice/transcribe',
          method: 'POST',
          headers: {
            Cookie: cookie,
            Origin: origin,
            'X-CSRF-Token': csrf,
            'Content-Type': 'audio/webm',
            'Content-Length': String(MAX_VOICE_AUDIO_BYTES + 1),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
          });
          res.on('end', () => {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { code?: string };
            resolve({ status: res.statusCode ?? 0, body });
          });
        },
      );
      req.on('error', reject);
      req.end();
    })();
  });
}

describe('voice transcription API', () => {
  it('denies unauthenticated access to both routes', async () => {
    await request(server).get('/api/voice/status').expect(401);
    await request(server)
      .post('/api/voice/transcribe')
      .set('Content-Type', 'audio/webm')
      .send(Buffer.from([0, 1, 2]))
      .expect(401);
  });

  it('reports the transcriber status to the owner', async () => {
    const res = await owner.agent.get('/api/voice/status');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      available: false,
      reason: 'whisper model not configured for this test',
    });
  });

  it('rejects an unsupported content type', async () => {
    const res = await owner.agent
      .post('/api/voice/transcribe')
      .set('X-CSRF-Token', owner.csrfToken)
      .set('Origin', origin)
      .set('Content-Type', 'application/json')
      .send({});
    expect(res.status).toBe(415);
    expect((res.body as { code?: string }).code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('requires the CSRF token on transcribe', async () => {
    const res = await owner.agent
      .post('/api/voice/transcribe')
      .set('Origin', origin)
      .set('Content-Type', 'audio/webm')
      .send(Buffer.from([0, 1, 2]));
    expect(res.status).toBe(403);
  });

  it('keeps working in the first window after a second one was opened', async () => {
    const second = await owner.agent.get('/api/auth/csrf').expect(200);
    expect((second.body as { csrfToken: string }).csrfToken).toBe(owner.csrfToken);
    const other = await request(server)
      .post('/api/auth/signin')
      .set('Origin', origin)
      .send({ passphrase: TEST_PASSPHRASE });
    expect((other.body as AuthSession).csrfToken).not.toBe(owner.csrfToken);
  });

  it('transcribes audio and leaves no temp file behind', async () => {
    const res = await owner.agent
      .post('/api/voice/transcribe')
      .set('X-CSRF-Token', owner.csrfToken)
      .set('Origin', origin)
      .set('Content-Type', 'audio/webm')
      .send(Buffer.from([0, 1, 2, 3]));
    expect(res.status).toBe(201);
    expect((res.body as VoiceTranscribeResult).text).toBe('hello from the local whisper');
    expect(transcriber.audioPaths).toHaveLength(1);
    expect(readdirSync(tempDir)).toEqual([]);
  });

  it('deletes the temp file when transcription fails', async () => {
    transcriber.result = new Error('whisper process crashed');
    try {
      const res = await owner.agent
        .post('/api/voice/transcribe')
        .set('X-CSRF-Token', owner.csrfToken)
        .set('Origin', origin)
        .set('Content-Type', 'audio/wav')
        .send(Buffer.from([0, 1]));
      expect(res.status).toBe(500);
      expect((res.body as { code?: string }).code).toBe('TRANSCRIPTION_FAILED');
      expect(readdirSync(tempDir)).toEqual([]);
    } finally {
      transcriber.result = 'hello from the local whisper';
    }
  });

  it('shows the engines and refuses one that is not set up', async () => {
    await request(server).get('/api/voice/settings').expect(401);
    const res = await owner.agent.get('/api/voice/settings').expect(200);
    const settings = res.body as SpeechSettings;
    expect(settings.engines.map((e) => e.id)).toEqual(['parakeet', 'whisper']);
    const put = (body: unknown) =>
      owner.agent
        .put('/api/voice/settings')
        .set('X-CSRF-Token', owner.csrfToken)
        .set('Origin', origin)
        .send(body as object);
    await put({ engine: 'nobody', language: 'auto' }).expect(400);
    await put({ engine: null, language: 'klingon' }).expect(400);
    const changed = await put({ engine: null, language: 'de' }).expect(200);
    expect((changed.body as SpeechSettings).chosen).toEqual({ engine: null, language: 'de' });
  });

  it('shows the voices, refuses one that is not set up, and leaves speaking to the browser', async () => {
    await request(server).get('/api/voice/speaking').expect(401);
    await request(server).post('/api/voice/speak').send({ text: 'Hi', language: 'en' }).expect(401);
    const res = await owner.agent.get('/api/voice/speaking').expect(200);
    const settings = res.body as SpeakingSettings;
    expect(settings.speakers.map((s) => s.id)).toEqual(['chatterbox', 'browser']);
    expect(settings.active).toBe('browser');
    const send = (method: 'put' | 'post', path: string, body: object) =>
      owner.agent[method](path)
        .set('X-CSRF-Token', owner.csrfToken)
        .set('Origin', origin)
        .send(body);
    await send('put', '/api/voice/speaking', { speaker: 'chatterbox' }).expect(400);
    await send('put', '/api/voice/speaking', { speaker: 'browser' }).expect(200);
    await send('post', '/api/voice/speaking/prepare', {}).expect(202);
    const faster = await send('put', '/api/voice/speaking/speed', { speed: 1.5 }).expect(200);
    expect((faster.body as { speed: number }).speed).toBe(1.5);
    await send('put', '/api/voice/speaking/speed', { speed: 3 }).expect(400);
    await send('put', '/api/voice/speaking/speed', { speed: '1.5' }).expect(400);
    await send('post', '/api/voice/speak', { text: 'Hi', language: 'en' }).expect(204);
    await send('post', '/api/voice/speak', { text: ' ', language: 'en' }).expect(400);
    await send('post', '/api/voice/speak', { text: 'a'.repeat(601), language: 'en' }).expect(400);
  });

  it('rejects an oversized upload before reading the body', async () => {
    const result = await rawOversizedPost();
    expect(result.status).toBe(413);
    expect(result.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
