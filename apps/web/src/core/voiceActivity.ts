/**
 * What the voice code is doing right now, shared with the living core.
 *
 * The microphone hook reports its real loudness here while it records, and the
 * spoken-reply hook reports when a reply is read aloud. Nothing in this file
 * opens the microphone or reads audio itself.
 */

export type VoiceMode = 'off' | 'listening' | 'speaking';

/** Loudness the core shows while a reply is read aloud and the engine reports no word timing. */
export const SPEAKING_FLOOR = 0.3;
/** How fast a reported peak fades, in milliseconds. */
const DECAY_MS = 180;

let mode: VoiceMode = 'off';
let peak = 0;
let peakAt = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function now(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

/** Subscribe for useSyncExternalStore. */
export function subscribeVoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getVoiceMode(): VoiceMode {
  return mode;
}

/** The microphone started or stopped recording. */
export function setListening(on: boolean): void {
  const next: VoiceMode = on ? 'listening' : mode === 'listening' ? 'off' : mode;
  if (next === mode) return;
  mode = next;
  peak = 0;
  emit();
}

/** A reply started or stopped being read aloud. */
export function setSpeaking(on: boolean): void {
  const next: VoiceMode = on ? 'speaking' : mode === 'speaking' ? 'off' : mode;
  if (next === mode) return;
  mode = next;
  peak = on ? SPEAKING_FLOOR : 0;
  peakAt = now();
  emit();
}

/** A measured loudness between 0 and 1. */
export function reportLevel(level: number, at: number = now()): void {
  peak = Math.max(0, Math.min(1, level));
  peakAt = at;
}

/** The current loudness between 0 and 1; fades after the last report. */
export function getVoiceLevel(at: number = now()): number {
  if (mode === 'off') return 0;
  const faded = peak * Math.exp(-Math.max(0, at - peakAt) / DECAY_MS);
  return mode === 'speaking' ? Math.max(SPEAKING_FLOOR, faded) : faded;
}

/** Test helper: back to the quiet state. */
export function resetVoiceActivity(): void {
  mode = 'off';
  peak = 0;
  peakAt = 0;
  emit();
}
