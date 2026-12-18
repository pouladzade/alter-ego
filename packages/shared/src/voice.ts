import { z } from 'zod';

/** Capability report returned by `GET /api/voice/status`. */
export const voiceStatusSchema = z.object({
  available: z.boolean(),
  reason: z.string().optional(),
});
export type VoiceStatus = z.infer<typeof voiceStatusSchema>;

/** Result of `POST /api/voice/transcribe`: the detected text, returned only. */
export const voiceTranscribeResultSchema = z.object({
  text: z.string(),
});
export type VoiceTranscribeResult = z.infer<typeof voiceTranscribeResultSchema>;

/** Languages the owner may fix for an engine that otherwise has to guess. */
export const speechLanguageSchema = z.enum(['auto', 'en', 'de']);
export type SpeechLanguage = z.infer<typeof speechLanguageSchema>;

/** PUT /api/voice/settings. `engine: null` means the first one that is set up. */
export const speechChoiceSchema = z.strictObject({
  engine: z.string().min(1).max(40).nullable(),
  language: speechLanguageSchema,
});
export type SpeechChoice = z.infer<typeof speechChoiceSchema>;

/** One local program that turns speech into text. */
export interface SpeechEngineView {
  id: string;
  name: string;
  about: string;
  available: boolean;
  /** Why it cannot be used; null when it can. */
  reason: string | null;
  /** It takes a fixed language; the others recognize it themselves. */
  takesLanguage: boolean;
}

/** GET /api/voice/settings */
export interface SpeechSettings {
  engines: SpeechEngineView[];
  chosen: SpeechChoice;
  /** The engine that gets the next sentence; null when none is set up. */
  active: string | null;
  /** The last time the active engine failed and another one stepped in, since the app started. */
  lastFailure: { engine: string; insteadUsed: string | null; reason: string; at: string } | null;
}

/** Languages a reply can be spoken in. */
export const spokenLanguageSchema = z.enum(['en', 'de']);
export type SpokenLanguage = z.infer<typeof spokenLanguageSchema>;

/** The browser's own voice: always there, and it steps in when a local voice fails. */
export const BROWSER_SPEAKER = 'browser';

/** PUT /api/voice/speaking. `speaker: null` means the first one that is set up. */
export const speakerChoiceSchema = z.strictObject({
  speaker: z.string().min(1).max(40).nullable(),
});
export type SpeakerChoice = z.infer<typeof speakerChoiceSchema>;

/** How fast replies are read: 1 is the voice's own pace. The pitch stays the same. */
export const MIN_SPEAKING_SPEED = 0.75;
export const MAX_SPEAKING_SPEED = 2;
export const DEFAULT_SPEAKING_SPEED = 1;

/** PUT /api/voice/speaking/speed */
export const speakingSpeedSchema = z.strictObject({
  speed: z.number().min(MIN_SPEAKING_SPEED).max(MAX_SPEAKING_SPEED),
});
export type SpeakingSpeed = z.infer<typeof speakingSpeedSchema>;

/** POST /api/voice/speak: a sentence or two; long replies come in parts. */
export const MAX_SPOKEN_CHARS = 600;
export const speakRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(MAX_SPOKEN_CHARS),
  language: spokenLanguageSchema,
});
export type SpeakRequest = z.infer<typeof speakRequestSchema>;

/** One voice that reads replies aloud. */
export interface SpeakerView {
  id: string;
  name: string;
  about: string;
  available: boolean;
  /** Why it cannot be used; null when it can. */
  reason: string | null;
}

/** GET /api/voice/speaking */
export interface SpeakingSettings {
  speakers: SpeakerView[];
  chosen: SpeakerChoice;
  /** The voice that reads the next reply. */
  active: string;
  /** How fast every voice reads, from the next sentence on. */
  speed: number;
  /** The last time the active voice failed and the browser's voice stepped in, since the app started. */
  lastFailure: { speaker: string; reason: string; at: string } | null;
}
