import { useSyncExternalStore } from 'react';
import { hasBrowserVoice } from './browserVoice';
import { canPlaySound } from './playSound';
import { stopReading } from './readAloud';

/*
 * Whether replies are read aloud. One setting for the whole page: the header, the
 * message box, Settings and the spoken command "mute" all change the same one.
 */

const STORAGE_KEY = 'alter-ego.speak-replies';
const listeners = new Set<() => void>();

export function canSpeak(): boolean {
  return canPlaySound() || hasBrowserVoice();
}

export function soundOn(): boolean {
  return canSpeak() && localStorage.getItem(STORAGE_KEY) === 'on';
}

/** Who talks to the clone expects to hear it, unless they turned the sound off before. */
export function soundOnUnlessChosen(): void {
  if (localStorage.getItem(STORAGE_KEY) === null) setSound(true);
}

/** Turning it off also ends what is being read right now. */
export function setSound(on: boolean): void {
  localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  if (!on) stopReading();
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  // Another tab of the app changed it.
  window.addEventListener('storage', tell);
  return () => {
    listeners.delete(tell);
    window.removeEventListener('storage', tell);
  };
}

export function useSound(): boolean {
  return useSyncExternalStore(subscribe, soundOn, () => false);
}
