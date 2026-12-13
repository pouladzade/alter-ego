/** Maximum accepted upload size (bytes). Streaming uploads are rejected above this. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** MIME types the ingestion pipeline can honestly extract. Others are rejected. */
export const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  'text/plain',
  'text/markdown',
  'application/pdf',
]);

/** File extensions accepted at upload, mapped to an allowed MIME type. */
export const ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.pdf',
]);

export function isAllowedMimeType(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType.toLowerCase());
}

export function isAllowedExtension(fileName: string): boolean {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) {
    return false;
  }
  return ALLOWED_EXTENSIONS.has(fileName.slice(dot).toLowerCase());
}
