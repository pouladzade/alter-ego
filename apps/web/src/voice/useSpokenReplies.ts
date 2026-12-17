import { useCallback, useState } from 'react';
import { prepareSpeech } from '../api/voice';
import { readAloud, stopReading } from './readAloud';
import { canSpeak, setSound, soundOn, useSound } from './soundSetting';
import { pageLog } from '../core/log';
import { speakable } from './speakable';

export interface SpokenReplies {
  supported: boolean;
  enabled: boolean;
  /** Why the last attempt to speak did not work, or null. */
  error: string | null;
  setEnabled: (on: boolean) => void;
  /** Gets the voice ready while a reply is being written, so that it starts without a wait. */
  prepare: () => void;
  /** Reads text aloud; resolves when it has finished (or at once when off). */
  speak: (text: string) => Promise<void>;
  /** Reads one sentence of the app itself, whatever the setting. */
  say: (text: string) => Promise<void>;
  cancel: () => void;
}

/** Replies read aloud; off by default. Which voice reads them is chosen in Settings. */
export function useSpokenReplies(): SpokenReplies {
  const enabled = useSound();
  const [error, setError] = useState<string | null>(null);

  const setEnabled = useCallback((on: boolean) => {
    setSound(on);
    setError(null);
  }, []);

  const say = useCallback(async (text: string): Promise<void> => {
    if (!canSpeak()) return;
    setError(null);
    try {
      await readAloud(text);
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : String(problem);
      pageLog.write('warn', 'voice', `Could not read aloud: ${message}`);
      setError(message);
    }
  }, []);

  const speak = useCallback(
    (text: string) => (soundOn() ? say(speakable(text)) : Promise.resolve()),
    [say],
  );

  const prepare = useCallback(() => {
    if (soundOn()) prepareSpeech();
  }, []);

  return {
    supported: canSpeak(),
    enabled,
    error,
    setEnabled,
    prepare,
    speak,
    say,
    cancel: stopReading,
  };
}
