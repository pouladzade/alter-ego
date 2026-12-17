import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  SpeechChoice,
  SpeechSettings,
  VoiceStatus,
  VoiceTranscribeResult,
} from '@alter-ego/shared';
import { AuditRepository } from '@alter-ego/storage';
import { requireOwner, type AuthorizationContext } from '../authorization/authorization-context';
import { AppException, transcriptionFailed, unsupportedMediaType, validation } from '../errors';
import { SpeechToText } from './transcriber';
import type { Transcriber } from './transcriber';
import {
  extensionForMediaType,
  isAcceptedAudioType,
  MAX_VOICE_AUDIO_BYTES,
  normalizeMediaType,
} from './media';

/** Injection token for the `Transcriber` (overridden with a fake in tests). */
export const TRANSCRIBER = Symbol('TRANSCRIBER');

/** Injection token for the private temp directory that holds uploaded audio. */
export const VOICE_TEMP_DIR = Symbol('VOICE_TEMP_DIR');

export interface TranscribeInput {
  contentType: string;
  data: Buffer;
}

/**
 * Writes the uploaded audio to a private temp file, transcribes it, and always
 * deletes the file (also when the transcriber fails). Only the returned text
 * leaves this service; the audio is never stored or logged.
 */
@Injectable()
export class VoiceService {
  constructor(
    @Inject(TRANSCRIBER) private readonly transcriber: Transcriber,
    @Inject(VOICE_TEMP_DIR) private readonly tempDir: string,
    @Inject(SpeechToText) private readonly speech: Pick<SpeechToText, 'settings' | 'choose'>,
    @Inject(AuditRepository) private readonly audit: Pick<AuditRepository, 'record'>,
  ) {
    mkdirSync(this.tempDir, { recursive: true, mode: 0o700 });
  }

  status(ctx: AuthorizationContext): VoiceStatus {
    requireOwner(ctx);
    return this.transcriber.status();
  }

  settings(ctx: AuthorizationContext): SpeechSettings {
    requireOwner(ctx);
    return this.speech.settings();
  }

  /** Which engine listens, from the next sentence on. */
  choose(ctx: AuthorizationContext, choice: SpeechChoice): SpeechSettings {
    requireOwner(ctx);
    const refused = this.speech.choose(choice);
    if (refused !== null) {
      throw validation(refused);
    }
    this.audit.record({
      actor: 'owner',
      action: 'voice.engine.chosen',
      decision: 'allow',
      targetType: 'voice',
      targetId: choice.engine,
      reason: JSON.stringify(choice),
    });
    return this.speech.settings();
  }

  async transcribe(
    ctx: AuthorizationContext,
    input: TranscribeInput,
  ): Promise<VoiceTranscribeResult> {
    requireOwner(ctx);

    const mediaType = normalizeMediaType(input.contentType);
    if (mediaType === null || !isAcceptedAudioType(mediaType)) {
      throw unsupportedMediaType(
        `unsupported audio content type "${input.contentType}" (expected audio/webm, audio/wav or audio/ogg)`,
      );
    }

    if (input.data.length > MAX_VOICE_AUDIO_BYTES) {
      throw new AppException(
        'PAYLOAD_TOO_LARGE',
        `audio exceeds the ${MAX_VOICE_AUDIO_BYTES} byte upload limit`,
        413,
      );
    }

    const audioPath = join(
      this.tempDir,
      `voice-${randomUUID()}${extensionForMediaType(mediaType)}`,
    );
    try {
      await writeFile(audioPath, input.data, { mode: 0o600 });
      const text = await this.transcriber.transcribe(audioPath);
      return { text };
    } catch (err) {
      if (err instanceof AppException) {
        throw err;
      }
      throw transcriptionFailed(err instanceof Error ? err.message : 'transcription failed');
    } finally {
      await rm(audioPath, { force: true });
    }
  }
}
