import { useCallback, useEffect, useRef, useState } from 'react';
import { guessLanguage } from './speechLanguage';

const STORAGE_KEY = 'alter-ego.speak-replies';

function supported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export interface SpokenReplies {
  supported: boolean;
  enabled: boolean;
  setEnabled: (on: boolean) => void;
  /** Reads text aloud; resolves when it has finished (or at once when off). */
  speak: (text: string) => Promise<void>;
  cancel: () => void;
}

/** Spoken replies through the browser's built-in voices; off by default. */
export function useSpokenReplies(): SpokenReplies {
  const [enabled, setEnabledState] = useState(
    () => supported() && localStorage.getItem(STORAGE_KEY) === 'on',
  );
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const cancel = useCallback(() => {
    if (supported()) window.speechSynthesis.cancel();
  }, []);

  const setEnabled = useCallback(
    (on: boolean) => {
      setEnabledState(on);
      localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
      if (!on) cancel();
    },
    [cancel],
  );

  const speak = useCallback((text: string) => {
    if (!supported() || !enabledRef.current || text.trim().length === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = guessLanguage(text);
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      window.speechSynthesis.speak(utterance);
    });
  }, []);

  useEffect(() => cancel, [cancel]);

  return { supported: supported(), enabled, setEnabled, speak, cancel };
}
