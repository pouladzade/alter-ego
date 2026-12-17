import type { AuthSession, AuthStatus, CsrfToken } from '@alter-ego/shared';
import { desktop } from '../core/desktop';
import { getJson, postJson } from './client';
import { setCsrfToken, clearCsrfToken } from './client';

/** In the window on the desktop the owner stays signed in; a browser tab ends after an hour. */
const stay = desktop !== undefined;

export function fetchAuthStatus(): Promise<AuthStatus> {
  return getJson<AuthStatus>('/api/auth/status');
}

/**
 * Reloads the session-bound CSRF token after a page load: the in-memory token
 * is lost on reload, and POSTs would otherwise fail with "missing CSRF token"
 * until the owner signs in again.
 */
export async function refreshCsrf(): Promise<void> {
  const token = await getJson<CsrfToken>('/api/auth/csrf');
  setCsrfToken(token.csrfToken);
}

export async function setup(passphrase: string): Promise<AuthSession> {
  const session = await postJson<AuthSession>('/api/auth/setup', { passphrase, stay });
  setCsrfToken(session.csrfToken);
  return session;
}

export async function signIn(passphrase: string): Promise<AuthSession> {
  const session = await postJson<AuthSession>('/api/auth/signin', { passphrase, stay });
  setCsrfToken(session.csrfToken);
  return session;
}

export async function signOut(): Promise<{ ok: boolean }> {
  const result = await postJson<{ ok: boolean }>('/api/auth/signout', {});
  clearCsrfToken();
  return result;
}
