import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProcessRunner } from '../src/voice/command';
import { createEngine, defaultLanguage, engineSpecs } from '../src/voice/engines';
import { SpeechToText } from '../src/voice/transcriber';
import { createWavConverter } from '../src/voice/wav';

const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
});

/** Two engines that are set up, with made-up programs; `answers` says what each program does. */
function setup(answers: Record<string, string | Error> = {}, without: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-speech-'));
  folders.push(dir);
  const file = (name: string): string => {
    const path = join(dir, name);
    writeFileSync(path, 'x');
    return path;
  };
  const env: NodeJS.ProcessEnv = {
    ALTER_EGO_PARAKEET_PATH: file('parakeet-cli'),
    ALTER_EGO_PARAKEET_MODEL: file('parakeet.bin'),
    ALTER_EGO_WHISPER_PATH: file('whisper-cli'),
    ALTER_EGO_WHISPER_MODEL: file('whisper.bin'),
  };
  for (const name of without) delete env[name];
  const calls: { program: string; args: string[] }[] = [];
  const runner: ProcessRunner = {
    run: (executable, args) => {
      const program = executable.split('/').at(-1) ?? '';
      calls.push({ program, args });
      if (program === 'ffmpeg') writeFileSync(args.at(-1) ?? '', 'wav');
      const answer = answers[program] ?? `  ${program} heard this \n`;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  const saved = new Map<string, string>();
  const speech = new SpeechToText(
    engineSpecs.map((spec) => createEngine(spec, env, runner)),
    createWavConverter('ffmpeg', runner),
    { get: (key) => saved.get(key) ?? null, set: (key, value) => void saved.set(key, value) },
    defaultLanguage(env),
    () => new Date('2026-12-17T18:00:00.000Z'),
  );
  return { speech, calls, dir, env, file, saved };
}
const exit = (code: number): Error => Object.assign(new Error('secret words'), { code });

describe('the engines that turn speech into text', () => {
  it('uses Parakeet first, and Whisper when the owner chooses it, from the next clip on', async () => {
    const t = setup();
    const wav = t.file('clip.wav');
    await expect(t.speech.transcribe(wav)).resolves.toBe('parakeet-cli heard this');
    expect(t.speech.settings()).toMatchObject({ active: 'parakeet', chosen: { engine: null } });
    expect(t.speech.choose({ engine: 'whisper', language: 'de' })).toBeNull();
    await expect(t.speech.transcribe(wav)).resolves.toBe('whisper-cli heard this');
    expect(t.calls.map((c) => c.program)).toEqual(['parakeet-cli', 'whisper-cli']);
    expect(t.calls[0]?.args).not.toContain('--language');
    expect(t.calls[1]?.args.join(' ')).toContain('--language de');
    expect(t.calls.every((c) => c.args.at(-1) === wav)).toBe(true);
  });

  it('lets the other one take the same clip when the chosen one fails, and says so', async () => {
    const t = setup({ 'parakeet-cli': exit(1) });
    await expect(t.speech.transcribe(t.file('clip.wav'))).resolves.toBe('whisper-cli heard this');
    expect(t.speech.settings().lastFailure).toEqual({
      engine: 'Parakeet',
      insteadUsed: 'Whisper',
      reason: 'Parakeet failed (exit code 1)',
      at: '2026-12-17T18:00:00.000Z',
    });
    t.speech.choose({ engine: 'whisper', language: 'auto' });
    expect(t.speech.settings().lastFailure).toBeNull();
  });

  it('reports the failure of the chosen one when none works, without what was said', async () => {
    const t = setup({ 'parakeet-cli': exit(1), 'whisper-cli': exit(2) });
    await expect(t.speech.transcribe(t.file('clip.wav'))).rejects.toThrow(
      /^Parakeet failed \(exit code 1\)$/,
    );
  });

  it('works with one engine, refuses to choose the other, and says what is missing', () => {
    const t = setup({}, ['ALTER_EGO_PARAKEET_MODEL']);
    expect(t.speech.status()).toEqual({ available: true });
    expect(t.speech.settings().active).toBe('whisper');
    expect(t.speech.settings().engines[0]).toMatchObject({
      available: false,
      reason: 'ALTER_EGO_PARAKEET_MODEL is not set',
    });
    expect(t.speech.choose({ engine: 'parakeet', language: 'auto' })).toContain('not set up');
    expect(t.speech.choose({ engine: 'nobody', language: 'auto' })).toContain('no speech engine');
    expect(t.saved.size).toBe(0);
  });

  it('is off when nothing is set up', async () => {
    const t = setup({}, ['ALTER_EGO_PARAKEET_PATH', 'ALTER_EGO_WHISPER_PATH']);
    expect(t.speech.status().available).toBe(false);
    expect(t.speech.status().reason).toContain('ALTER_EGO_PARAKEET_PATH');
    await expect(t.speech.transcribe(t.file('clip.wav'))).rejects.toThrow('no speech engine');
  });

  it('keeps a choice whose engine is gone, and a broken note does no harm', () => {
    const t = setup();
    t.speech.choose({ engine: 'parakeet', language: 'auto' });
    rmSync(t.env['ALTER_EGO_PARAKEET_MODEL'] ?? '');
    expect(t.speech.settings()).toMatchObject({
      active: 'whisper',
      chosen: { engine: 'parakeet' },
    });
    t.saved.set('speech', '{broken');
    expect(t.speech.settings().chosen).toEqual({ engine: null, language: 'auto' });
  });

  it('converts a recording once for both engines and deletes the converted file', async () => {
    const t = setup({ 'parakeet-cli': exit(1) });
    const webm = t.file('clip.webm');
    await expect(t.speech.transcribe(webm)).resolves.toBe('whisper-cli heard this');
    expect(t.calls.map((c) => c.program)).toEqual(['ffmpeg', 'parakeet-cli', 'whisper-cli']);
    expect(existsSync(`${webm}.wav`)).toBe(false);
    const missing = setup({ ffmpeg: Object.assign(new Error('x'), { code: 'ENOENT' }) });
    await expect(missing.speech.transcribe(missing.file('clip.webm'))).rejects.toThrow(
      'ffmpeg executable not found',
    );
  });

  it('takes the language from before only when it is one it can offer', () => {
    expect(defaultLanguage({ ALTER_EGO_WHISPER_LANGUAGE: 'de' })).toBe('de');
    expect(defaultLanguage({ ALTER_EGO_WHISPER_LANGUAGE: '--bad' })).toBe('auto');
  });
});
