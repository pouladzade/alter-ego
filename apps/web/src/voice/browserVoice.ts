const VOICE_WAIT_MS = 1500;

export function hasBrowserVoice(): boolean {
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

/** Reads text with the voice of the browser; resolves at its end and throws with a reason. */
export async function speakInBrowser(
  text: string,
  lang: 'de-DE' | 'en-US',
  signal: AbortSignal,
  events: { onStart: () => void; onLevel: (level: number) => void },
  /** 1 is the voice's own pace. */
  speed = 1,
): Promise<void> {
  const synth = hasBrowserVoice() ? window.speechSynthesis : null;
  const voices = synth ? await loadVoices() : [];
  // Turned off while the voices were loading.
  if (signal.aborted) return;
  if (!synth || voices.length === 0) {
    throw new Error(
      'This browser has no speech voices, so nothing can be read aloud. On Linux, install speech-dispatcher and espeak-ng, then restart the browser.',
    );
  }
  const voice = pickVoice(voices, lang);
  if (!voice) {
    throw new Error(`This browser has no ${lang.startsWith('de') ? 'German' : 'English'} voice.`);
  }
  await new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.rate = speed;
    const finish = (problem?: string) => {
      clearTimeout(guard);
      signal.removeEventListener('abort', stop);
      if (problem === undefined) resolve();
      else reject(new Error(problem));
    };
    const stop = () => {
      synth.cancel();
      finish();
    };
    // Some engines never report the end; do not hang hands-free forever.
    const guard = setTimeout(() => finish(), 10_000 + text.length * 120);
    signal.addEventListener('abort', stop);
    utterance.onstart = events.onStart;
    // Engines that report word timing give the core a real pulse per word.
    utterance.onboundary = () => events.onLevel(0.7);
    utterance.onend = () => finish();
    utterance.onerror = (event) => {
      const stopped = event.error === 'canceled' || event.error === 'interrupted';
      finish(stopped ? undefined : `The browser could not speak the reply (${event.error}).`);
    };
    // A queued utterance from before would block this one in some engines.
    synth.cancel();
    synth.speak(utterance);
  });
}
