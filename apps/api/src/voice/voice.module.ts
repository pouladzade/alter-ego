import { Module } from '@nestjs/common';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppMetaRepository } from '@alter-ego/storage';
import { localRunner } from './command';
import { createEngine, defaultLanguage, engineSpecs } from './engines';
import { SpeechToText } from './transcriber';
import { VoiceController } from './voice.controller';
import { TRANSCRIBER, VOICE_TEMP_DIR, VoiceService } from './voice.service';
import { createWavConverter } from './wav';

export function createSpeechToText(
  memory: Pick<AppMetaRepository, 'get' | 'set'>,
  env: NodeJS.ProcessEnv = process.env,
): SpeechToText {
  return new SpeechToText(
    engineSpecs.map((spec) => createEngine(spec, env, localRunner)),
    createWavConverter(env['ALTER_EGO_FFMPEG_PATH'] || 'ffmpeg', localRunner),
    memory,
    defaultLanguage(env),
  );
}

/** Local (loopback) voice transcription with exchangeable engines. */
@Module({
  controllers: [VoiceController],
  providers: [
    VoiceService,
    {
      provide: SpeechToText,
      useFactory: (memory: AppMetaRepository) => createSpeechToText(memory),
      inject: [AppMetaRepository],
    },
    { provide: TRANSCRIBER, useExisting: SpeechToText },
    {
      provide: VOICE_TEMP_DIR,
      useFactory: () => mkdtempSync(join(tmpdir(), 'alter-ego-voice-')),
    },
  ],
})
export class VoiceModule {}
