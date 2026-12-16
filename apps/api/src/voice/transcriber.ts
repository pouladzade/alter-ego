import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { VoiceStatus } from '@alter-ego/shared';

/**
 * Local speech-to-text boundary. `WhisperCppTranscriber` runs a local
 * `whisper.cpp` command line program; tests inject a fake so no model is ever
 * downloaded and no real speech recognition runs.
 *
 * `whisper.cpp` reads WAV input. WebM and Ogg uploads are converted to 16 kHz
 * mono WAV with ffmpeg before transcription. The ffmpeg executable comes from
 * `ALTER_EGO_FFMPEG_PATH` (default `ffmpeg`) and the whisper executable and
 * model file from `ALTER_EGO_WHISPER_PATH` and `ALTER_EGO_WHISPER_MODEL`.
 */

export interface Transcriber {
  transcribe(audioPath: string): Promise<string>;
  status(): VoiceStatus;
}

/**
 * Runs a local command and resolves to its trimmed stdout. Injected so tests
 * can exercise the adapter deterministically without a real process.
 */
export interface ProcessRunner {
  run(executable: string, args: string[], timeoutMs: number): Promise<string>;
}

export interface WhisperCppOptions {
  executable: string | null;
  model: string | null;
  ffmpegPath: string;
  timeoutMs: number;
  /** Spoken language: `auto` (default, detects English or German) or a code such as `en`. */
  language?: string;
}

const DEFAULT_FFMPEG = 'ffmpeg';
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

function isWavPath(path: string): boolean {
  return /\.(wav|wave)$/i.test(path);
}

function convertPathFor(audioPath: string): string {
  return join(dirname(audioPath), `${basename(audioPath)}.wav`);
}

function whisperArgs(model: string, wavPath: string, language: string): string[] {
  return ['--model', model, '--language', language, '--no-timestamps', '--file', wavPath];
}

/**
 * Describes a failed local command without including its stdout/stderr, so no
 * audio or transcript text is ever echoed into an error message.
 */
function describeFailure(program: string, err: unknown): string {
  const error = err instanceof Error ? err : new Error(String(err));
  const withCode = error as Error & { code?: unknown; killed?: unknown };
  if (withCode.killed === true) {
    return `${program} did not finish within its time limit`;
  }
  if (withCode.code === 'ENOENT') {
    return `${program} executable not found on this system`;
  }
  if (typeof withCode.code === 'number') {
    return `${program} failed (exit code ${withCode.code})`;
  }
  if (typeof withCode.code === 'string') {
    return `${program} failed (${withCode.code})`;
  }
  return `${program} failed`;
}

const defaultRunner: ProcessRunner = {
  run(executable, args, timeoutMs) {
    return new Promise<string>((resolve, reject) => {
      execFile(
        executable,
        args,
        { timeout: timeoutMs, maxBuffer: MAX_STDOUT_BYTES },
        (err, stdout) => {
          if (err) {
            const failure: Error = err;
            reject(failure);
            return;
          }
          resolve(stdout);
        },
      );
    });
  },
};

/** Resolves the whisper/ffmpeg configuration from environment variables. */
export function resolveWhisperOptions(env: NodeJS.ProcessEnv = process.env): WhisperCppOptions {
  const executable = env['ALTER_EGO_WHISPER_PATH'];
  const model = env['ALTER_EGO_WHISPER_MODEL'];
  const ffmpeg = env['ALTER_EGO_FFMPEG_PATH'];
  const language = env['ALTER_EGO_WHISPER_LANGUAGE'];
  return {
    executable: typeof executable === 'string' && executable.length > 0 ? executable : null,
    model: typeof model === 'string' && model.length > 0 ? model : null,
    ffmpegPath: typeof ffmpeg === 'string' && ffmpeg.length > 0 ? ffmpeg : DEFAULT_FFMPEG,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    language:
      typeof language === 'string' && /^(auto|[a-z]{2,3})$/.test(language) ? language : 'auto',
  };
}

export class WhisperCppTranscriber implements Transcriber {
  constructor(
    private readonly options: WhisperCppOptions,
    private readonly runner: ProcessRunner = defaultRunner,
  ) {}

  status(): VoiceStatus {
    const executable = this.options.executable;
    if (executable === null) {
      return { available: false, reason: 'ALTER_EGO_WHISPER_PATH is not set' };
    }
    if (!existsSync(executable)) {
      return { available: false, reason: `whisper executable not found at ${executable}` };
    }
    const model = this.options.model;
    if (model === null) {
      return { available: false, reason: 'ALTER_EGO_WHISPER_MODEL is not set' };
    }
    if (!existsSync(model)) {
      return { available: false, reason: `whisper model not found at ${model}` };
    }
    return { available: true };
  }

  async transcribe(audioPath: string): Promise<string> {
    const executable = this.options.executable;
    if (executable === null) {
      throw new Error('ALTER_EGO_WHISPER_PATH is not set');
    }
    if (!existsSync(executable)) {
      throw new Error(`whisper executable not found at ${executable}`);
    }
    const model = this.options.model;
    if (model === null) {
      throw new Error('ALTER_EGO_WHISPER_MODEL is not set');
    }
    if (!existsSync(model)) {
      throw new Error(`whisper model not found at ${model}`);
    }

    let convertedPath: string | null = null;
    try {
      let wavPath = audioPath;
      if (!isWavPath(audioPath)) {
        convertedPath = convertPathFor(audioPath);
        await this.convertToWav(audioPath, convertedPath);
        wavPath = convertedPath;
      }
      let stdout: string;
      try {
        stdout = await this.runner.run(
          executable,
          whisperArgs(model, wavPath, this.options.language ?? 'auto'),
          this.options.timeoutMs,
        );
      } catch (err) {
        throw new Error(describeFailure(basename(executable), err), { cause: err });
      }
      return stdout.trim();
    } finally {
      if (convertedPath !== null) {
        await rm(convertedPath, { force: true });
      }
    }
  }

  private async convertToWav(inputPath: string, outputPath: string): Promise<void> {
    const args = [
      '-y',
      '-i',
      inputPath,
      '-ar',
      '16000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      outputPath,
    ];
    try {
      await this.runner.run(this.options.ffmpegPath, args, this.options.timeoutMs);
    } catch (err) {
      throw new Error(`audio conversion failed: ${describeFailure(this.options.ffmpegPath, err)}`, {
        cause: err,
      });
    }
  }
}
