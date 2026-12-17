import { useCallback, useEffect, useRef, useState } from 'react';
import { reportLevel, setSpeaking } from '../core/voiceActivity';
import { guessLanguage } from './speechLanguage';

const STORAGE_KEY = 'alter-ego.speak-replies';
const VOICE_WAIT_MS = 1500;

function supported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Browsers load their voice list late; wait briefly for it instead of speaking into nothing. */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const now = window.speechSynthesis.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    const done = () => {
      synth.removeEventListener('voiceschanged', done);
      clearTimeout(timer);
      resolve(synth.getVoices());
    };
    const timer = setTimeout(done, VOICE_WAIT_MS);
    synth.addEventListener('voiceschanged', done);
  });
}

/** The best installed voice for a language tag like de-DE: exact match, then same language. */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  lang: string,
): SpeechSynthesisVoice | undefined {
  const wanted = lang.toLowerCase().replace('_', '-');
  const base = wanted.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === wanted) ??
    voices.find((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === base)
  );
}

export interface SpokenReplies {
  supported: boolean;
  enabled: boolean;
  /** Why the last attempt to speak did not work, or null. */
  error: string | null;
  setEnabled: (on: boolean) => void;
  /** Reads text aloud; resolves when it has finished (or at once when off). */
  speak: (text: string) => Promise<void>;
  /** Reads a short sample, even when replies are off, so the owner can check the voice. */
  test: () => Promise<void>;
  cancel: () => void;
}

/** Spoken replies through the browser's built-in voices; off by default. */
export function useSpokenReplies(): SpokenReplies {
  const [enabled, setEnabledState] = useState(
    () => supported() && localStorage.getItem(STORAGE_KEY) === 'on',
  );
  const [error, setError] = useState<string | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const cancel = useCallback(() => {
    if (supported()) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  const setEnabled = useCallback(
    (on: boolean) => {
      setEnabledState(on);
      localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
      if (!on) cancel();
      setError(null);
    },
    [cancel],
  );

  const say = useCallback(async (text: string): Promise<void> => {
    if (!supported() || text.trim().length === 0) return;
    const voices = await loadVoices();
    const lang = guessLanguage(text);
    const voice = pickVoice(voices, lang);
    if (voices.length === 0) {
      setError(
        'This browser has no speech voices, so nothing can be read aloud. On Linux, install speech-dispatcher and espeak-ng, then restart the browser.',
      );
      return;
    }
    if (!voice) {
      setError(`This browser has no ${lang.startsWith('de') ? 'German' : 'English'} voice.`);
      return;
    }
    setError(null);
    await new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = voice.lang;
      utterance.voice = voice;
      // Some engines never report the end; do not hang hands-free forever.
      const guard = setTimeout(() => finish(), 10_000 + text.length * 120);
      const finish = () => {
        clearTimeout(guard);
        setSpeaking(false);
        resolve();
      };
      utterance.onstart = () => setSpeaking(true);
      // Engines that report word timing give the core a real pulse per word.
      utterance.onboundary = () => reportLevel(0.7);
      utterance.onend = finish;
      utterance.onerror = (event) => {
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          setError(`The browser could not speak the reply (${event.error}).`);
        }
        finish();
      };
      // A queued utterance from before would block this one in some engines.
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    });
  }, []);

  const speak = useCallback(
    (text: string) => (enabledRef.current ? say(text) : Promise.resolve()),
    [say],
  );

  const test = useCallback(() => say('This is how replies will sound.'), [say]);

  useEffect(() => cancel, [cancel]);

  return { supported: supported(), enabled, error, setEnabled, speak, test, cancel };
}
