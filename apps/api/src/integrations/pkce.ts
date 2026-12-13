import { createHash, randomBytes } from 'node:crypto';

/** The RFC 7636 code-challenge method Google requires for desktop OAuth. */
export const PKCE_METHOD = 'S256';

/** A PKCE code verifier together with its S256 challenge. */
export interface PkcePair {
  verifier: string;
  challenge: string;
}

/**
 * A verifier is 43–128 URL-safe characters (`A-Z a-z 0-9 - . _ ~`). Google's
 * native-app OAuth requires PKCE; the S256 challenge is what is placed in the
 * authorization URL so the verifier is never exposed in a URL or browser
 * history.
 */
const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

/** Generates a fresh, high-entropy PKCE verifier + S256 challenge. */
export function generatePkcePair(): PkcePair {
  const bytes = randomBytes(48);
  let verifier = '';
  for (const byte of bytes) {
    verifier += VERIFIER_ALPHABET[byte % VERIFIER_ALPHABET.length] ?? '';
  }
  return { verifier, challenge: s256Challenge(verifier) };
}

/** Computes the RFC 7636 S256 challenge for a verifier. */
export function s256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

/** True when `verifier` is a well-formed RFC 7636 verifier (43–128 chars). */
export function isValidCodeVerifier(verifier: string): boolean {
  if (verifier.length < 43 || verifier.length > 128) {
    return false;
  }
  for (const ch of verifier) {
    if (!VERIFIER_ALPHABET.includes(ch)) {
      return false;
    }
  }
  return true;
}
