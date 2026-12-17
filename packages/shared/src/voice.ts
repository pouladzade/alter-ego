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
