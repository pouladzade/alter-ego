import { useSyncExternalStore } from 'react';
import { DEFAULT_SPEAKING_SPEED, MAX_SPEAKING_SPEED, MIN_SPEAKING_SPEED } from '@alter-ego/shared';
import { fetchSpeaking, fetchSpeech } from '../api/voice';
import { reportLevel, setSpeaking } from '../core/voiceActivity';
import { speakInBrowser } from './browserVoice';
import { canPlaySound, playSound } from './playSound';
import { spokenParts } from './spokenParts';
import { pageLog } from '../core/log';
import { guessLanguage } from './speechLanguage';

/*
 * Reads one text at a time for the whole page. The voice on this computer makes the text
 * part by part: the next part is made while the one before is played. When there is no
 * local voice, or it fails, the browser's voice reads everything that is left.
 */

let current: AbortController | null = null;

/** A wait shorter than this needs no words. */
const NOTICEABLE_MS = 1500;
const listeners = new Set<() => void>();
let gettingReady = false;

function setGettingReady(on: boolean): void {
  if (gettingReady === on) return;
  gettingReady = on;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** The voice is loading and there is nothing to hear yet. */
export function useVoiceGettingReady(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => gettingReady,
    () => false,
  );
}

/** Ends at once what is being read. */
export function stopReading(): void {
  current?.abort();
  current = null;
  setGettingReady(false);
  setSpeaking(false);
}

/** Resolves when the text was read or stopped; throws with a reason when nothing could read it. */
export async function readAloud(text: string): Promise<void> {
  stopReading();
  if (text.trim() === '') return;
  const reading = new AbortController();
  current = reading;
  const noticeable = setTimeout(() => setGettingReady(true), NOTICEABLE_MS);
  const started = (): void => {
    clearTimeout(noticeable);
    if (current === reading) setGettingReady(false);
  };
  reading.signal.addEventListener('abort', () => clearTimeout(noticeable));
  try {
    await read(text, reading.signal, {
      onStart: () => {
        started();
        setSpeaking(true);
      },
      onLevel: (level) => reportLevel(level),
    });
  } finally {
    started();
    if (current === reading) stopReading();
  }
}

/** A speed the players can use; anything else reads at the voice's own pace. */
export function usableSpeed(speed: unknown): number {
  return typeof speed === 'number' && speed >= MIN_SPEAKING_SPEED && speed <= MAX_SPEAKING_SPEED
    ? speed
    : DEFAULT_SPEAKING_SPEED;
}

async function read(
  text: string,
  signal: AbortSignal,
  events: { onStart: () => void; onLevel: (level: number) => void },
): Promise<void> {
  const lang = guessLanguage(text);
  const language = lang === 'de-DE' ? 'de' : 'en';
  const parts = spokenParts(text, language);
  const make = (part: string | undefined): Promise<ArrayBuffer | null> =>
    part === undefined || !canPlaySound()
      ? Promise.resolve(null)
      : fetchSpeech({ text: part, language }, signal).catch((error: unknown) => {
          if (!signal.aborted) {
            pageLog.write(
              'warn',
              'voice',
              `The local voice failed, the browser reads: ${String(error)}`,
            );
          }
          return null;
        });
  // The speed is asked each time, so a change in Settings or another window holds at once.
  const speedAsked = fetchSpeaking().then(
    (settings) => usableSpeed(settings.speed),
    () => DEFAULT_SPEAKING_SPEED,
  );
  let next = make(parts[0]);
  const speed = await speedAsked;
  for (let i = 0; i < parts.length; i += 1) {
    const sound = await next;
    if (signal.aborted) return;
    if (sound === null) {
      await speakInBrowser(parts.slice(i).join(' '), lang, signal, events, speed);
      return;
    }
    next = make(parts[i + 1]);
    await playSound(sound, signal, events, speed);
    if (signal.aborted) return;
  }
}
