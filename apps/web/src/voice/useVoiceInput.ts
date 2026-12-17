import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchVoiceStatus, transcribeAudio } from '../api/voice';
import { pageLog } from '../core/log';
import { reportLevel, setListening } from '../core/voiceActivity';

export type VoicePhase = 'idle' | 'recording' | 'transcribing';

export interface VoiceInput {
  /** False until the server reports local transcription ready and the browser can record. */
  available: boolean;
  /** Why voice is off, in plain words; null when available. */
  reason: string | null;
  phase: VoicePhase;
  error: string | null;
  start: () => Promise<void>;
  stop: () => void;
  /** Stops recording and throws the clip away without transcribing it. */
  cancel: () => void;
}

/** Loudness (0 to 1) above which the microphone is taken to hear speech. */
const SPEECH_LEVEL = 0.02;
const SILENCE_STOP_MS = 1500;
const NO_SPEECH_MS = 8000;
const MAX_RECORDING_MS = 60_000;

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
}

/**
 * Push-to-talk recording. One clip is recorded in memory, sent to the local
 * transcriber, and handed to `onTranscript`; the clip is dropped afterwards.
 * The transcript is never sent anywhere automatically — the caller shows it
 * for review first.
 */
export function useVoiceInput(
  onTranscript: (text: string) => void,
  onNoSpeech?: () => void,
): VoiceInput {
  const [available, setAvailable] = useState(false);
  const [reason, setReason] = useState<string | null>('Checking voice input…');
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onNoSpeechRef = useRef(onNoSpeech);
  onNoSpeechRef.current = onNoSpeech;
  const monitor = useRef<number | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const heardSpeech = useRef(false);
  const discard = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (
        typeof MediaRecorder === 'undefined' ||
        !navigator.mediaDevices ||
        pickMimeType() === undefined
      ) {
        setReason('This browser cannot record audio.');
        return;
      }
      try {
        const status = await fetchVoiceStatus();
        if (cancelled) return;
        setAvailable(status.available);
        setReason(
          status.available ? null : (status.reason ?? 'Local transcription is not set up.'),
        );
      } catch {
        if (!cancelled) setReason('Voice status could not be read.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const release = useCallback(() => {
    if (monitor.current !== null) window.clearInterval(monitor.current);
    monitor.current = null;
    void audioContext.current?.close();
    audioContext.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    recorder.current = null;
    setListening(false);
  }, []);

  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      // Closed while it recorded: nobody will read the text.
      gone.current = true;
      discard.current = true;
      release();
    };
  }, [release]);

  /** Stops the recording by itself after the speaker goes quiet, or when nobody speaks. */
  const watchLevel = useCallback((media: MediaStream, finish: () => void) => {
    const AudioCtx = window.AudioContext;
    if (typeof AudioCtx === 'undefined') return;
    const ctx = new AudioCtx();
    audioContext.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(media).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const startedAt = Date.now();
    let lastVoice = startedAt;
    monitor.current = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const v of samples) sum += v * v;
      const now = Date.now();
      const loudness = Math.sqrt(sum / samples.length);
      reportLevel(Math.min(1, loudness * 5));
      if (loudness > SPEECH_LEVEL) {
        heardSpeech.current = true;
        lastVoice = now;
      }
      const silentFor = now - lastVoice;
      if (
        (heardSpeech.current && silentFor > SILENCE_STOP_MS) ||
        (!heardSpeech.current && now - startedAt > NO_SPEECH_MS) ||
        now - startedAt > MAX_RECORDING_MS
      ) {
        finish();
      }
    }, 100);
  }, []);

  const start = useCallback(async () => {
    if (!available || phase !== 'idle') return;
    setError(null);
    const mimeType = pickMimeType();
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (gone.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      recorder.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        const clip = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
        const spoke = heardSpeech.current;
        const dropped = discard.current;
        discard.current = false;
        release();
        if (dropped || clip.size === 0 || !spoke) {
          setPhase('idle');
          if (!dropped && !spoke) onNoSpeechRef.current?.();
          return;
        }
        setPhase('transcribing');
        void transcribeAudio(clip)
          .then((result) => {
            const text = result.text.trim();
            if (text.length === 0) {
              pageLog.write('info', 'voice', 'Nothing was understood in the clip');
              setError('No speech was detected. Try again.');
            } else onTranscriptRef.current(text);
          })
          .catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            pageLog.write('warn', 'voice', `Not understood: ${message}`);
            setError(message);
          })
          .finally(() => setPhase('idle'));
      };
      rec.start();
      heardSpeech.current = false;
      discard.current = false;
      watchLevel(media, () => {
        if (rec.state === 'recording') rec.stop();
      });
      setPhase('recording');
      setListening(true);
      pageLog.write('debug', 'voice', 'Listening');
    } catch (err) {
      release();
      setPhase('idle');
      pageLog.write('warn', 'voice', `The microphone could not be opened: ${String(err)}`);
      setError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in the browser to use voice.'
          : 'The microphone could not be opened.',
      );
    }
  }, [available, phase, release, watchLevel]);

  const stop = useCallback(() => {
    if (recorder.current && recorder.current.state === 'recording') recorder.current.stop();
  }, []);

  const cancel = useCallback(() => {
    discard.current = true;
    if (recorder.current && recorder.current.state === 'recording') recorder.current.stop();
    else discard.current = false;
  }, []);

  return { available, reason, phase, error, start, stop, cancel };
}
