import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpeaker, speakerSpecs } from '../src/voice/speakers';
import type { Speaker } from '../src/voice/speakers';
import { TextToSpeech } from '../src/voice/text-to-speech';

let errors: string[] = [];
beforeEach(() => {
  errors = [];
  vi.spyOn(Logger.prototype, 'error').mockImplementation((m: unknown) => {
    errors.push(String(m));
  });
});
afterEach(() => vi.restoreAllMocks());

class FakeSpeaker implements Speaker {
  readonly about = 'made up';
  missing: string | null = null;
  fails: string | null = null;
  said: string[] = [];
  prepared = 0;
  stopped = 0;
  constructor(readonly id: string) {}
  get name(): string {
    return this.id;
  }
  problem(): string | null {
    return this.missing;
  }
  prepare(): Promise<void> {
    this.prepared += 1;
    return this.fails === null ? Promise.resolve() : Promise.reject(new Error(this.fails));
  }
  speak(text: string, _language: string, signal?: AbortSignal): Promise<Buffer> {
    if (signal?.aborted) return Promise.reject(new Error('called off'));
    this.said.push(text);
    return this.fails === null
      ? Promise.resolve(Buffer.from(`${this.id}: ${text}`))
      : Promise.reject(new Error(this.fails));
  }
  stop(): void {
    this.stopped += 1;
  }
}

function setup() {
  const anna = new FakeSpeaker('anna');
  const ben = new FakeSpeaker('ben');
  const saved = new Map<string, string>();
  const time = { now: Date.parse('2026-12-17T20:00:00.000Z') };
  const voice = new TextToSpeech(
    [anna, ben],
    { get: (key) => saved.get(key) ?? null, set: (key, value) => void saved.set(key, value) },
    () => new Date(time.now),
  );
  const heard = async (text: string) => (await voice.speak(text, 'en'))?.toString() ?? null;
  return { anna, ben, saved, time, voice, heard };
}

describe('the voices that read replies aloud', () => {
  it('uses the first one that is set up until the owner chooses', async () => {
    const t = setup();
    expect(await t.heard('hi')).toBe('anna: hi');
    t.anna.missing = 'no model';
    expect(await t.heard('hi')).toBe('ben: hi');
    t.ben.missing = 'no model';
    expect(await t.heard('hi')).toBeNull();
    expect(t.voice.settings()).toMatchObject({ active: 'browser', chosen: { speaker: null } });
  });

  it('keeps the choice and gives back the memory of the voice that is no longer used', async () => {
    const t = setup();
    expect(t.voice.choose({ speaker: 'ben' })).toBeNull();
    expect(await t.heard('hi')).toBe('ben: hi');
    expect([t.anna.stopped, t.ben.stopped]).toEqual([1, 0]);
    expect(t.voice.choose({ speaker: 'browser' })).toBeNull();
    expect(await t.heard('hi')).toBeNull();
    expect(t.ben.stopped).toBe(1);
    await t.voice.prepare();
    expect(t.ben.prepared).toBe(0);
  });

  it('reads at the pace of the voice until the owner sets a speed, and keeps it', () => {
    const t = setup();
    expect(t.voice.settings().speed).toBe(1);
    t.voice.setSpeed({ speed: 1.25 });
    expect(t.voice.settings().speed).toBe(1.25);
    // A stored value that no longer fits counts as the voice's own pace.
    t.saved.set('speaking-speed', '{"speed":9}');
    expect(t.voice.settings().speed).toBe(1);
  });

  it('refuses a voice that is unknown or not set up', () => {
    const t = setup();
    t.ben.missing = 'no model';
    expect(t.voice.choose({ speaker: 'carl' })).toContain('no voice "carl"');
    expect(t.voice.choose({ speaker: 'ben' })).toBe('ben is not set up: no model');
    expect(t.saved.size).toBe(0);
  });

  it('leaves the reading to the browser for a while after a failure, and reports it once', async () => {
    const t = setup();
    t.anna.fails = 'the graphics card is full';
    await t.voice.prepare();
    expect(await t.heard('one')).toBeNull();
    expect(await t.heard('two')).toBeNull();
    expect(t.anna.said).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(t.voice.settings().lastFailure).toMatchObject({
      speaker: 'anna',
      reason: 'the graphics card is full',
    });
    t.anna.fails = null;
    t.time.now += 5 * 60_000;
    expect(await t.heard('three')).toBe('anna: three');
  });

  it('tries again at once when the owner chooses the voice again', async () => {
    const t = setup();
    t.anna.fails = 'broken';
    expect(await t.heard('one')).toBeNull();
    t.anna.fails = null;
    t.voice.choose({ speaker: 'anna' });
    expect(await t.heard('two')).toBe('anna: two');
  });

  it('does not count a reply that was stopped as a failure', async () => {
    const t = setup();
    await expect(t.voice.speak('hi', 'en', AbortSignal.abort())).rejects.toThrow();
    expect(errors).toEqual([]);
    expect(t.voice.settings().lastFailure).toBeNull();
  });
});

describe('Chatterbox', () => {
  const [spec] = speakerSpecs;
  if (!spec) throw new Error('no voice is defined');

  it('says what is missing', () => {
    expect(createSpeaker(spec, {}).problem()).toBe('ALTER_EGO_CHATTERBOX_PYTHON is not set');
    expect(
      createSpeaker(spec, {
        ALTER_EGO_CHATTERBOX_PYTHON: process.execPath,
        ALTER_EGO_CHATTERBOX_MODEL: '/nowhere/model',
      }).problem(),
    ).toBe('what ALTER_EGO_CHATTERBOX_MODEL names does not exist');
  });

  it('gets the text and a small environment, and never a download', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'alter-ego-speaker-'));
    try {
      // Stands in for Python; "$@" is: -I <worker> <model>
      const python = join(dir, 'python');
      writeFileSync(
        python,
        `#!/bin/sh\necho '{"ready":true}'\nread -r line\nprintf '{"wav":"%s"}\\n' "$(printf '%s|%s|%s|%s|%s' "$1" "\${2##*/}" "$line" "$HF_HUB_OFFLINE" "$SECRET" | base64 -w0)"\n`,
        { mode: 0o755 },
      );
      const speaker = createSpeaker(spec, {
        PATH: process.env['PATH'],
        SECRET: 'key',
        ALTER_EGO_CHATTERBOX_PYTHON: python,
        ALTER_EGO_CHATTERBOX_MODEL: dir,
      });
      const sound = await speaker.speak('Hallo.', 'de');
      speaker.stop();
      expect(sound.toString()).toBe('-I|chatterbox.py|{"text":"Hallo.","language":"de"}|1|');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
