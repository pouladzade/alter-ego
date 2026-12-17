import { Module } from '@nestjs/common';
import { SystemLog } from '../logs/system-log';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppMetaRepository } from '@alter-ego/storage';
import { localRunner } from './command';
import { createEngine, defaultLanguage, engineSpecs } from './engines';
import { createSpeaker, speakerSpecs } from './speakers';
import { TextToSpeech } from './text-to-speech';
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

/** Voice on this computer: exchangeable engines that listen, and exchangeable voices that speak. */
@Module({
  controllers: [VoiceController],
  providers: [
    VoiceService,
    {
      provide: SpeechToText,
      useFactory: (memory: AppMetaRepository) => createSpeechToText(memory),
      inject: [AppMetaRepository],
    },
    {
      provide: TextToSpeech,
      useFactory: (memory: AppMetaRepository, log: SystemLog) =>
        new TextToSpeech(
          speakerSpecs.map((spec) =>
            createSpeaker(spec, process.env, undefined, (level, message, more) =>
              log.write({ ...more, level, source: 'program', area: 'voice', message }),
            ),
          ),
          memory,
        ),
      inject: [AppMetaRepository, SystemLog],
    },
    { provide: TRANSCRIBER, useExisting: SpeechToText },
    {
      provide: VOICE_TEMP_DIR,
      useFactory: () => mkdtempSync(join(tmpdir(), 'alter-ego-voice-')),
    },
  ],
})
export class VoiceModule {}
