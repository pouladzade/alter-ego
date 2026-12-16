/**
 * Audio media-type handling shared by the voice controller and service. The
 * transcriber accepts WAV natively; WebM and Ogg uploads are converted to WAV
 * with ffmpeg before transcription (see `transcriber.ts`).
 */

/** Maximum accepted audio size in bytes (5 MB). */
export const MAX_VOICE_AUDIO_BYTES = 5 * 1024 * 1024;

/** Audio types the voice endpoint accepts as a raw request body. */
export const ACCEPTED_AUDIO_TYPES: ReadonlySet<string> = new Set([
  'audio/webm',
  'audio/wav',
  'audio/ogg',
]);

/**
 * Normalizes a `Content-Type` header to its bare media type (lower-cased, no
 * parameters). Returns `null` when the header is absent or empty.
 */
export function normalizeMediaType(header: string | undefined): string | null {
  if (typeof header !== 'string') {
    return null;
  }
  const first = header.split(';')[0];
  if (first === undefined) {
    return null;
  }
  const trimmed = first.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function isAcceptedAudioType(mediaType: string): boolean {
  return ACCEPTED_AUDIO_TYPES.has(mediaType);
}

/** File extension (with leading dot) used for a temp file of this media type. */
export function extensionForMediaType(mediaType: string): string {
  if (mediaType === 'audio/webm') {
    return '.webm';
  }
  if (mediaType === 'audio/wav') {
    return '.wav';
  }
  return '.ogg';
}
