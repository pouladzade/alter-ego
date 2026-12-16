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
