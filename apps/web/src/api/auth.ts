import type { AuthSession, AuthStatus } from '@alter-ego/shared';
import { getJson, postJson } from './client';
import { setCsrfToken, clearCsrfToken } from './client';

export function fetchAuthStatus(): Promise<AuthStatus> {
  return getJson<AuthStatus>('/api/auth/status');
}

export async function setup(passphrase: string): Promise<AuthSession> {
  const session = await postJson<AuthSession>('/api/auth/setup', { passphrase });
  setCsrfToken(session.csrfToken);
  return session;
}

export async function signIn(passphrase: string): Promise<AuthSession> {
  const session = await postJson<AuthSession>('/api/auth/signin', { passphrase });
  setCsrfToken(session.csrfToken);
  return session;
}

export async function signOut(): Promise<{ ok: boolean }> {
  const result = await postJson<{ ok: boolean }>('/api/auth/signout', {});
  clearCsrfToken();
  return result;
}
