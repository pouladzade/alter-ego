import { beforeEach, describe, expect, it, vi } from 'vitest';

const played: string[] = [];
const inBrowser: string[] = [];
const asked: string[] = [];
let answer: (text: string) => Promise<string | null>;
let playing: (signal: AbortSignal) => Promise<void>;
let speed = 1;
const speeds: number[] = [];

vi.mock('../api/voice', () => ({
  fetchSpeaking: () => Promise.resolve({ speed }),
  fetchSpeech: async ({ text }: { text: string }) => {
    asked.push(text);
    return answer(text);
  },
}));
vi.mock('./playSound', () => ({
  canPlaySound: () => true,
  playSound: async (
    sound: string,
    signal: AbortSignal,
    events: { onStart: () => void },
    rate: number,
  ) => {
    speeds.push(rate);
    events.onStart();
    played.push(sound);
    await playing(signal);
  },
}));
vi.mock('./browserVoice', () => ({
  speakInBrowser: (
    text: string,
    _lang: string,
    _signal: AbortSignal,
    _events: unknown,
    rate: number,
  ) => {
    speeds.push(rate);
    inBrowser.push(text);
    return Promise.resolve();
  },
}));

const { readAloud, stopReading, usableSpeed } = await import('./readAloud');
const { getVoiceMode } = await import('../core/voiceActivity');

const FIRST = 'I checked your mail this morning.';
const SECOND = 'Two people wrote to you.';
const TEXT = `${FIRST} ${SECOND}`;

beforeEach(() => {
  for (const list of [played, inBrowser, asked, speeds]) list.length = 0;
  speed = 1;
  answer = (text) => Promise.resolve(text);
  playing = () => Promise.resolve();
});

describe('usableSpeed', () => {
  it('falls back to the pace of the voice for anything out of range or missing', () => {
    expect(usableSpeed(1.5)).toBe(1.5);
    for (const wrong of [undefined, null, '1.5', 0.2, 9, Number.NaN])
      expect(usableSpeed(wrong)).toBe(1);
  });
});

describe('readAloud', () => {
  it('reads every part, local or in the browser, at the speed from Settings', async () => {
    speed = 1.5;
    await readAloud(TEXT);
    answer = () => Promise.resolve(null);
    await readAloud(TEXT);
    expect(speeds).toEqual([1.5, 1.5, 1.5]);
  });

  it('plays the parts in order and makes the next one while one is played', async () => {
    const askedWhilePlaying: number[] = [];
    playing = () => {
      askedWhilePlaying.push(asked.length);
      expect(getVoiceMode()).toBe('speaking');
      return Promise.resolve();
    };
    await readAloud(TEXT);
    expect(played).toEqual([FIRST, SECOND]);
    expect(askedWhilePlaying).toEqual([2, 2]);
    expect(inBrowser).toEqual([]);
    expect(getVoiceMode()).toBe('off');
  });

  it('lets the browser read everything when there is no local voice', async () => {
    answer = () => Promise.resolve(null);
    await readAloud(TEXT);
    expect(inBrowser).toEqual([TEXT]);
  });

  it('goes on with the browser from the sentence that failed', async () => {
    answer = (text) =>
      text === SECOND ? Promise.reject(new Error('gone')) : Promise.resolve(text);
    await readAloud(TEXT);
    expect(played).toEqual([FIRST]);
    expect(inBrowser).toEqual([SECOND]);
  });

  it('says nothing more after it was stopped', async () => {
    playing = (signal) =>
      new Promise((resolve) => signal.addEventListener('abort', () => resolve()));
    const reading = readAloud(TEXT);
    await vi.waitFor(() => expect(played).toEqual([FIRST]));
    stopReading();
    await reading;
    expect(played).toEqual([FIRST]);
    expect(inBrowser).toEqual([]);
    expect(getVoiceMode()).toBe('off');
  });

  it('stops the old text when a new one comes', async () => {
    playing = (signal) =>
      played.at(-1) === FIRST
        ? new Promise((resolve) => signal.addEventListener('abort', () => resolve()))
        : Promise.resolve();
    const old = readAloud(TEXT);
    await vi.waitFor(() => expect(played).toEqual([FIRST]));
    await readAloud('This is the newer answer.');
    await old;
    expect(played).toEqual([FIRST, 'This is the newer answer.']);
  });
});
