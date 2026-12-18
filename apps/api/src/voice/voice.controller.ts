import { Body, Controller, Get, HttpCode, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  speakerChoiceSchema,
  speakingSpeedSchema,
  speakRequestSchema,
  speechChoiceSchema,
} from '@alter-ego/shared';
import type {
  SpeakingSettings,
  SpeechSettings,
  VoiceStatus,
  VoiceTranscribeResult,
} from '@alter-ego/shared';
import type { AuthenticatedRequest } from '../authorization/authorization-context';
import { ownerContextFor } from '../authorization/authorization-context';
import { AppException, unsupportedMediaType } from '../errors';
import { parse } from '../experts/experts.controller';
import { VoiceService } from './voice.service';
import { isAcceptedAudioType, MAX_VOICE_AUDIO_BYTES, normalizeMediaType } from './media';

function contentTypeHeader(req: Request): string | undefined {
  const header = req.headers['content-type'];
  return typeof header === 'string' ? header : undefined;
}

function parseContentLength(header: string | undefined): number | null {
  if (typeof header !== 'string' || !/^\d+$/.test(header)) {
    return null;
  }
  const value = Number(header);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Reads the raw request body up to `maxBytes`. The declared `Content-Length`
 * is checked first so an oversized request is rejected before the body is
 * buffered; the streaming cap is a fallback for chunked bodies.
 */
function readRawBody(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const declared = parseContentLength(req.headers['content-length'] ?? undefined);
    if (declared !== null && declared > maxBytes) {
      reject(
        new AppException(
          'PAYLOAD_TOO_LARGE',
          `audio exceeds the ${maxBytes} byte upload limit`,
          413,
        ),
      );
      return;
    }

    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (error: AppException): void => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) {
        return;
      }
      total += chunk.byteLength;
      if (total > maxBytes) {
        fail(
          new AppException(
            'PAYLOAD_TOO_LARGE',
            `audio exceeds the ${maxBytes} byte upload limit`,
            413,
          ),
        );
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });

    req.on('error', (err) => {
      fail(new AppException('VALIDATION', `failed to read audio body: ${err.message}`, 400));
    });
  });
}

/** Owner-facing voice surface: listening (speech to text) and speaking (replies read aloud). */
@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Get('status')
  status(@Req() req: AuthenticatedRequest): VoiceStatus {
    return this.voice.status(ownerContextFor(req, 'voice.status'));
  }

  @Get('settings')
  settings(@Req() req: AuthenticatedRequest): SpeechSettings {
    return this.voice.settings(ownerContextFor(req, 'voice.settings'));
  }

  @Put('settings')
  choose(@Req() req: AuthenticatedRequest, @Body() body: unknown): SpeechSettings {
    return this.voice.choose(
      ownerContextFor(req, 'voice.settings.change'),
      parse(speechChoiceSchema, body),
    );
  }

  @Get('speaking')
  speaking(@Req() req: AuthenticatedRequest): SpeakingSettings {
    return this.voice.speakingSettings(ownerContextFor(req, 'voice.speaking'));
  }

  @Put('speaking')
  chooseSpeaker(@Req() req: AuthenticatedRequest, @Body() body: unknown): SpeakingSettings {
    return this.voice.chooseSpeaker(
      ownerContextFor(req, 'voice.speaking.change'),
      parse(speakerChoiceSchema, body),
    );
  }

  @Put('speaking/speed')
  setSpeakingSpeed(@Req() req: AuthenticatedRequest, @Body() body: unknown): SpeakingSettings {
    return this.voice.setSpeakingSpeed(
      ownerContextFor(req, 'voice.speaking.speed'),
      parse(speakingSpeedSchema, body),
    );
  }

  @Post('speaking/prepare')
  @HttpCode(202)
  prepareSpeaking(@Req() req: AuthenticatedRequest): { preparing: true } {
    this.voice.prepareSpeaking(ownerContextFor(req, 'voice.speaking.prepare'));
    return { preparing: true };
  }

  /** A WAV file, or 204 when the browser's own voice is to read the text. */
  @Post('speak')
  async speak(
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
    @Body() body: unknown,
  ): Promise<void> {
    const ctx = ownerContextFor(req, 'voice.speak');
    const request = parse(speakRequestSchema, body);
    // The owner turned the sound off or left the page: do not make what nobody hears.
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const sound = await this.voice.speak(ctx, request, gone.signal).catch((error: unknown) => {
      if (gone.signal.aborted) return null;
      throw error;
    });
    if (sound === null) {
      res.status(204).end();
      return;
    }
    res.status(200).set('Cache-Control', 'no-store').type('audio/wav').send(sound);
  }

  @Post('transcribe')
  async transcribe(@Req() req: AuthenticatedRequest): Promise<VoiceTranscribeResult> {
    const ctx = ownerContextFor(req, 'voice.transcribe');
    const mediaType = normalizeMediaType(contentTypeHeader(req));
    if (mediaType === null || !isAcceptedAudioType(mediaType)) {
      throw unsupportedMediaType(
        'unsupported audio content type (expected audio/webm, audio/wav or audio/ogg)',
      );
    }
    const data = await readRawBody(req, MAX_VOICE_AUDIO_BYTES);
    return this.voice.transcribe(ctx, { contentType: mediaType, data });
  }
}
