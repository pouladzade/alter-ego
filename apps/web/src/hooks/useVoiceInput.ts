import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchVoiceStatus, transcribeAudio } from '../api/voice';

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
}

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
export function useVoiceInput(onTranscript: (text: string) => void): VoiceInput {
  const [available, setAvailable] = useState(false);
  const [reason, setReason] = useState<string | null>('Checking voice input…');
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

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
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  useEffect(() => release, [release]);

  const start = useCallback(async () => {
    if (!available || phase !== 'idle') return;
    setError(null);
    const mimeType = pickMimeType();
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      recorder.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        const clip = new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/webm' });
        release();
        if (clip.size === 0) {
          setPhase('idle');
          return;
        }
        setPhase('transcribing');
        void transcribeAudio(clip)
          .then((result) => {
            const text = result.text.trim();
            if (text.length === 0) setError('No speech was detected. Try again.');
            else onTranscriptRef.current(text);
          })
          .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
          .finally(() => setPhase('idle'));
      };
      rec.start();
      setPhase('recording');
    } catch (err) {
      release();
      setPhase('idle');
      setError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in the browser to use voice.'
          : 'The microphone could not be opened.',
      );
    }
  }, [available, phase, release]);

  const stop = useCallback(() => {
    if (recorder.current && recorder.current.state === 'recording') recorder.current.stop();
  }, []);

  return { available, reason, phase, error, start, stop };
}
