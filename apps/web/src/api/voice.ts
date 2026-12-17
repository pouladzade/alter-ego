import { voiceStatusSchema, voiceTranscribeResultSchema } from '@alter-ego/shared';
import type {
  SpeechChoice,
  SpeechSettings,
  VoiceStatus,
  VoiceTranscribeResult,
} from '@alter-ego/shared';
import { getJson, putJson } from './client';
import { csrfHeaders } from './client';

export function fetchVoiceStatus(): Promise<VoiceStatus> {
  return getJson<unknown>('/api/voice/status').then((v) => voiceStatusSchema.parse(v));
}

export function fetchSpeechSettings(): Promise<SpeechSettings> {
  return getJson<SpeechSettings>('/api/voice/settings');
}

export function chooseSpeech(choice: SpeechChoice): Promise<SpeechSettings> {
  return putJson<SpeechSettings>('/api/voice/settings', choice);
}

/** Sends one recorded clip to the local transcriber. Audio is never stored. */
export async function transcribeAudio(clip: Blob): Promise<VoiceTranscribeResult> {
  const res = await fetch('/api/voice/transcribe', {
    method: 'POST',
    headers: csrfHeaders({ 'Content-Type': clip.type.split(';')[0] || 'audio/webm' }),
    body: clip,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = (await res.json()) as { message?: string };
      detail = body.message ? `: ${body.message}` : '';
    } catch {
      /* no body */
    }
    throw new Error(`transcription failed (${res.status})${detail}`);
  }
  return voiceTranscribeResultSchema.parse(await res.json());
}
