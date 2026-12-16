import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WhisperCppTranscriber, resolveWhisperOptions } from '../src/voice/transcriber';
import type { ProcessRunner } from '../src/voice/transcriber';

interface RecordedCall {
  executable: string;
  args: string[];
}

function fakeRunner(stdout: string): ProcessRunner & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  return {
    calls,
    async run(executable: string, args: string[]): Promise<string> {
      calls.push({ executable, args });
      return Promise.resolve(stdout);
    },
  };
}

function failingRunner(failingExecutable: string, code: string | number): ProcessRunner {
  return {
    async run(executable: string): Promise<string> {
      if (executable === failingExecutable) {
        const err = new Error('failure') as Error & { code: string | number };
        err.code = code;
        return Promise.reject(err);
      }
      return Promise.resolve('text');
    },
  };
}

function makeFile(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-whisper-'));
  const path = join(dir, name);
  writeFileSync(path, 'fixture');
  return path;
}

function makeDir(): string {
  return mkdtempSync(join(tmpdir(), 'alter-ego-whisper-media-'));
}

describe('resolveWhisperOptions', () => {
  it('maps environment variables and defaults ffmpeg to its bare name', () => {
    const options = resolveWhisperOptions({
      ALTER_EGO_WHISPER_PATH: '/usr/local/bin/whisper-cli',
      ALTER_EGO_WHISPER_MODEL: '/models/ggml-small.bin',
    });
    expect(options).toMatchObject({
      executable: '/usr/local/bin/whisper-cli',
      model: '/models/ggml-small.bin',
      ffmpegPath: 'ffmpeg',
      timeoutMs: 60_000,
    });
  });

  it('reads the language and falls back to auto for anything unexpected', () => {
    expect(resolveWhisperOptions({ ALTER_EGO_WHISPER_LANGUAGE: 'de' }).language).toBe('de');
    expect(resolveWhisperOptions({ ALTER_EGO_WHISPER_LANGUAGE: '--bad' }).language).toBe('auto');
    expect(resolveWhisperOptions({}).language).toBe('auto');
  });

  it('treats empty or missing engine variables as unset', () => {
    expect(resolveWhisperOptions({})).toMatchObject({ executable: null, model: null });
    expect(
      resolveWhisperOptions({ ALTER_EGO_WHISPER_PATH: '', ALTER_EGO_WHISPER_MODEL: '' }),
    ).toMatchObject({ executable: null, model: null });
  });

  it('honours a custom ffmpeg path', () => {
    expect(resolveWhisperOptions({ ALTER_EGO_FFMPEG_PATH: '/usr/bin/ffmpeg' }).ffmpegPath).toBe(
      '/usr/bin/ffmpeg',
    );
  });
});

describe('WhisperCppTranscriber.status', () => {
  it('reports not configured when the executable is missing', () => {
    const transcriber = new WhisperCppTranscriber({
      executable: null,
      model: null,
      ffmpegPath: 'ffmpeg',
      timeoutMs: 1_000,
    });
    expect(transcriber.status()).toEqual({
      available: false,
      reason: 'ALTER_EGO_WHISPER_PATH is not set',
    });
  });

  it('reports not configured when the model is missing', () => {
    const transcriber = new WhisperCppTranscriber({
      executable: makeFile('whisper'),
      model: null,
      ffmpegPath: 'ffmpeg',
      timeoutMs: 1_000,
    });
    expect(transcriber.status()).toEqual({
      available: false,
      reason: 'ALTER_EGO_WHISPER_MODEL is not set',
    });
  });

  it('reports available when executable and model exist', () => {
    const transcriber = new WhisperCppTranscriber({
      executable: makeFile('whisper'),
      model: makeFile('model.bin'),
      ffmpegPath: 'ffmpeg',
      timeoutMs: 1_000,
    });
    expect(transcriber.status()).toEqual({ available: true });
  });
});

describe('WhisperCppTranscriber.transcribe', () => {
  it('rejects with a clear error when the engine is not configured', async () => {
    const transcriber = new WhisperCppTranscriber({
      executable: null,
      model: null,
      ffmpegPath: 'ffmpeg',
      timeoutMs: 1_000,
    });
    await expect(transcriber.transcribe('clip.wav')).rejects.toThrow(
      'ALTER_EGO_WHISPER_PATH is not set',
    );
  });

  it('transcribes a WAV with the expected arguments and trims the output', async () => {
    const executable = makeFile('whisper');
    const model = makeFile('model.bin');
    const runner = fakeRunner('   hi there  ');
    const transcriber = new WhisperCppTranscriber(
      { executable, model, ffmpegPath: 'ffmpeg', timeoutMs: 1_000 },
      runner,
    );
    const wav = makeFile('clip.wav');

    await expect(transcriber.transcribe(wav)).resolves.toBe('hi there');
    expect(runner.calls).toHaveLength(1);
    expect(runner.calls[0]?.executable).toBe(executable);
    expect(runner.calls[0]?.args).toEqual([
      '--model',
      model,
      '--language',
      'auto',
      '--no-timestamps',
      '--file',
      wav,
    ]);
  });

  it('passes a configured language to the engine', async () => {
    const executable = makeFile('whisper');
    const model = makeFile('model.bin');
    const runner = fakeRunner('hallo');
    const transcriber = new WhisperCppTranscriber(
      { executable, model, ffmpegPath: 'ffmpeg', timeoutMs: 1_000, language: 'de' },
      runner,
    );
    await transcriber.transcribe(makeFile('clip.wav'));
    expect(runner.calls[0]?.args.slice(2, 4)).toEqual(['--language', 'de']);
  });

  it('converts a non-WAV upload with ffmpeg before transcribing, then deletes the converted file', async () => {
    const executable = makeFile('whisper');
    const model = makeFile('model.bin');
    const runner = fakeRunner('converted text');
    const transcriber = new WhisperCppTranscriber(
      { executable, model, ffmpegPath: '/usr/bin/ffmpeg', timeoutMs: 1_000 },
      runner,
    );

    const dir = makeDir();
    try {
      const webm = join(dir, 'clip.webm');
      const convertedWav = `${webm}.wav`;
      writeFileSync(webm, Buffer.from([0]));
      writeFileSync(convertedWav, Buffer.from([0]));

      await expect(transcriber.transcribe(webm)).resolves.toBe('converted text');

      expect(runner.calls).toHaveLength(2);
      expect(runner.calls[0]?.executable).toBe('/usr/bin/ffmpeg');
      expect(runner.calls[0]?.args).toEqual([
        '-y',
        '-i',
        webm,
        '-ar',
        '16000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        convertedWav,
      ]);
      expect(runner.calls[1]?.executable).toBe(executable);
      expect(runner.calls[1]?.args.slice(-1)).toEqual([convertedWav]);
      expect(existsSync(convertedWav)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a clear error when ffmpeg is missing', async () => {
    const executable = makeFile('whisper');
    const model = makeFile('model.bin');
    const transcriber = new WhisperCppTranscriber(
      { executable, model, ffmpegPath: 'ffmpeg', timeoutMs: 1_000 },
      failingRunner('ffmpeg', 'ENOENT'),
    );
    const dir = makeDir();
    try {
      const webm = join(dir, 'clip.webm');
      writeFileSync(webm, Buffer.from([0]));
      await expect(transcriber.transcribe(webm)).rejects.toThrow(
        'ffmpeg executable not found on this system',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a clear error when whisper exits non-zero', async () => {
    const executable = makeFile('whisper');
    const model = makeFile('model.bin');
    const transcriber = new WhisperCppTranscriber(
      { executable, model, ffmpegPath: 'ffmpeg', timeoutMs: 1_000 },
      failingRunner(executable, 1),
    );
    await expect(transcriber.transcribe(makeFile('clip.wav'))).rejects.toThrow(
      'whisper failed (exit code 1)',
    );
  });
});
