/** Session cookie name and parsing/serialization helpers. */

export const SESSION_COOKIE = 'alter_ego_session';

export const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour; re-authentication on expiry.

/**
 * In the window on the desktop the owner stays signed in until they sign out. Browsers keep no
 * cookie longer than 400 days, so it starts anew each time the window loads the app.
 */
export const STAY_TTL_MS = 400 * 24 * 60 * 60 * 1000;

/** Parses the `Cookie` request header into a plain record (no external deps). */
export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) {
    return result;
  }
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) {
      continue;
    }
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key.length > 0) {
      result[key] = value;
    }
  }
  return result;
}

/** Serializes the session cookie with restrictive attributes. */
export function serializeSessionCookie(value: string, maxAgeSeconds: number): string {
  // SameSite=Strict plus HttpOnly. Path is scoped to root. No `Secure` because
  // the local installation serves over loopback HTTP; a future TLS deployment
  // must add `Secure`.
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
}
