import { rm } from 'node:fs/promises';
import type { ProcessRunner } from './command';
import { describeFailure } from './command';

/** Every engine gets the same sound: 16 kHz, one channel, WAV. */
export interface WavConverter {
  /** Runs `use` with the clip as WAV and removes a converted file afterwards, also on failure. */
  withWav<T>(audioPath: string, use: (wavPath: string) => Promise<T>): Promise<T>;
}

const TIMEOUT_MS = 30_000;

export function createWavConverter(ffmpeg: string, runner: ProcessRunner): WavConverter {
  return {
    async withWav(audioPath, use) {
      if (/\.(wav|wave)$/i.test(audioPath)) {
        return use(audioPath);
      }
      const wav = `${audioPath}.wav`;
      const sound = ['-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le'];
      try {
        try {
          await runner.run(ffmpeg, ['-y', '-i', audioPath, ...sound, wav], TIMEOUT_MS);
        } catch (err) {
          throw new Error(`audio conversion failed: ${describeFailure('ffmpeg', err)}`, {
            cause: err,
          });
        }
        return await use(wav);
      } finally {
        await rm(wav, { force: true });
      }
    },
  };
}
