import { Module } from '@nestjs/common';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VoiceController } from './voice.controller';
import { TRANSCRIBER, VOICE_TEMP_DIR, VoiceService } from './voice.service';
import { WhisperCppTranscriber, resolveWhisperOptions } from './transcriber';

/** Local (loopback) voice transcription behind a swappable transcriber. */
@Module({
  controllers: [VoiceController],
  providers: [
    VoiceService,
    {
      provide: TRANSCRIBER,
      useFactory: () => new WhisperCppTranscriber(resolveWhisperOptions()),
    },
    {
      provide: VOICE_TEMP_DIR,
      useFactory: () => mkdtempSync(join(tmpdir(), 'alter-ego-voice-')),
    },
  ],
})
export class VoiceModule {}
