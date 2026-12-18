import { voiceStatusSchema, voiceTranscribeResultSchema } from '@alter-ego/shared';
import type {
  SpeakRequest,
  SpeakerChoice,
  SpeakingSettings,
  SpeakingSpeed,
  SpeechChoice,
  SpeechSettings,
  VoiceStatus,
  VoiceTranscribeResult,
} from '@alter-ego/shared';
import { getJson, postJson, putJson } from './client';
import { csrfHeaders, watchedFetch } from './client';

export function fetchVoiceStatus(): Promise<VoiceStatus> {
  return getJson<unknown>('/api/voice/status').then((v) => voiceStatusSchema.parse(v));
}

export function fetchSpeechSettings(): Promise<SpeechSettings> {
  return getJson<SpeechSettings>('/api/voice/settings');
}

export function chooseSpeech(choice: SpeechChoice): Promise<SpeechSettings> {
  return putJson<SpeechSettings>('/api/voice/settings', choice);
}

export function fetchSpeaking(): Promise<SpeakingSettings> {
  return getJson<SpeakingSettings>('/api/voice/speaking');
}

export function chooseSpeaker(choice: SpeakerChoice): Promise<SpeakingSettings> {
  return putJson<SpeakingSettings>('/api/voice/speaking', choice);
}

export function setSpeakingSpeed(choice: SpeakingSpeed): Promise<SpeakingSettings> {
  return putJson<SpeakingSettings>('/api/voice/speaking/speed', choice);
}

/** Loads the local voice ahead of a reply. When that fails, the reply itself shows it. */
export function prepareSpeech(): void {
  postJson('/api/voice/speaking/prepare', {}).catch(() => undefined);
}

/** The sound of a part of a reply, or null when the browser's own voice is to read it. */
export async function fetchSpeech(
  part: SpeakRequest,
  signal: AbortSignal,
): Promise<ArrayBuffer | null> {
  const res = await watchedFetch('/api/voice/speak', {
    method: 'POST',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(part),
    signal,
  });
  if (!res.ok) throw new Error(`speaking failed (${res.status})`);
  return res.status === 204 ? null : res.arrayBuffer();
}

/** Sends one recorded clip to the local transcriber. Audio is never stored. */
export async function transcribeAudio(clip: Blob): Promise<VoiceTranscribeResult> {
  const res = await watchedFetch('/api/voice/transcribe', {
    method: 'POST',
    headers: csrfHeaders({ 'Content-Type': clip.type.split(';')[0] || 'audio/webm' }),
    body: clip,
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
