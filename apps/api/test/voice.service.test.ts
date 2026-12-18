import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SpeakingSettings, SpeechSettings, VoiceStatus } from '@alter-ego/shared';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { VoiceService } from '../src/voice/voice.service';
import { MAX_VOICE_AUDIO_BYTES } from '../src/voice/media';
import type { Transcriber } from '../src/voice/transcriber';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

class FakeTranscriber implements Transcriber {
  statusValue: VoiceStatus = { available: true };
  result: string | Error = 'hello voice';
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

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-voice-service-'));
  const transcriber = new FakeTranscriber();
  const service = new VoiceService(
    transcriber,
    dir,
    { settings: () => ({}) as SpeechSettings, choose: () => null },
    {
      settings: () => ({}) as SpeakingSettings,
      choose: () => null,
      setSpeed: () => undefined,
      prepare: () => Promise.resolve(),
      speak: () => Promise.resolve(null),
    },
    { record: () => undefined as never },
  );
  const files = (): string[] => readdirSync(dir);
  return { service, transcriber, dir, files };
}

function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

describe('VoiceService', () => {
  it('transcribes audio and deletes the temp file on success', async () => {
    const { service, transcriber, dir, files } = setup();
    try {
      const result = await service.transcribe(OWNER, {
        contentType: 'audio/webm',
        data: Buffer.from([0, 1, 2, 3]),
      });
      expect(result).toEqual({ text: 'hello voice' });
      expect(transcriber.audioPaths).toHaveLength(1);
      expect(transcriber.audioPaths[0]).toMatch(/\.webm$/);
      expect(files()).toEqual([]);
    } finally {
      cleanup(dir);
    }
  });

  it('deletes the temp file when the transcriber fails', async () => {
    const { service, transcriber, dir, files } = setup();
    try {
      transcriber.result = new Error('whisper process crashed');
      await expect(
        service.transcribe(OWNER, { contentType: 'audio/webm', data: Buffer.from([0]) }),
      ).rejects.toMatchObject({ code: 'TRANSCRIPTION_FAILED' });
      expect(files()).toEqual([]);
    } finally {
      cleanup(dir);
    }
  });

  it('rejects oversized audio before writing any file', async () => {
    const { service, dir, files } = setup();
    try {
      await expect(
        service.transcribe(OWNER, {
          contentType: 'audio/webm',
          data: Buffer.alloc(MAX_VOICE_AUDIO_BYTES + 1, 0x61),
        }),
      ).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
      expect(files()).toEqual([]);
    } finally {
      cleanup(dir);
    }
  });

  it('rejects an unsupported content type before writing any file', async () => {
    const { service, dir, files } = setup();
    try {
      await expect(
        service.transcribe(OWNER, { contentType: 'audio/mp4', data: Buffer.from([0]) }),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
      expect(files()).toEqual([]);
    } finally {
      cleanup(dir);
    }
  });

  it('rejects an empty content type as unsupported', async () => {
    const { service, dir, files } = setup();
    try {
      await expect(
        service.transcribe(OWNER, { contentType: '', data: Buffer.from([0]) }),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
      expect(files()).toEqual([]);
    } finally {
      cleanup(dir);
    }
  });

  it('is owner-only for both transcribe and status', async () => {
    const { service, dir } = setup();
    try {
      const worker: AuthorizationContext = { ...OWNER, principal: 'worker' };
      await expect(
        service.transcribe(worker, { contentType: 'audio/webm', data: Buffer.from([0]) }),
      ).rejects.toThrow();
      expect(() => service.status(worker)).toThrow();
    } finally {
      cleanup(dir);
    }
  });

  it('reports the transcriber status', () => {
    const { service, transcriber, dir } = setup();
    try {
      transcriber.statusValue = { available: false, reason: 'model missing' };
      expect(service.status(OWNER)).toEqual({ available: false, reason: 'model missing' });
    } finally {
      cleanup(dir);
    }
  });
});
