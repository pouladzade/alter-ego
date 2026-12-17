import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Owner passphrase hashing with a per-installation random salt. We use the
 * Node standard library's scrypt (memory-hard) rather than an external
 * dependency, and store only the derived hash and salt — never the passphrase.
 */
export function hashPassphrase(passphrase: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(passphrase, salt, 64);
  return { hash: derived.toString('hex'), salt };
}

export function verifyPassphrase(passphrase: string, salt: string, expectedHash: string): boolean {
  const derived = scryptSync(passphrase, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** SHA-256 hex digest, used for session and CSRF tokens stored at rest. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** A cryptographically random URL-safe token. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * The CSRF token of a session. It follows from the session token, so every window of one
 * sign-in gets the same one; the session token cannot be worked out from it.
 */
export function csrfTokenOf(sessionToken: string): string {
  return createHmac('sha256', sessionToken).update('alter-ego csrf').digest('base64url');
}
