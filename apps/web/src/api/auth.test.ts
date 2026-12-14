import { describe, it, expect, vi, afterEach } from 'vitest';
import { clearCsrfToken } from './client';
import { postJson } from './client';
import { refreshCsrf } from './auth';

/**
 * UI integration: after a page load the in-memory CSRF token is gone, so the
 * app re-fetches the session-bound token from /api/auth/csrf and attaches it to
 * subsequent unsafe requests. Without this, every POST fails with
 * "missing CSRF token" until the owner signs in again.
 */
describe('auth CSRF refresh', () => {
  const calls: Array<{ path: string; headers: Record<string, string> }> = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCsrfToken();
    calls.length = 0;
  });

  it('reloads the session CSRF token and attaches it to later POSTs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string, init?: RequestInit) => {
        const headers: Record<string, string> = {};
        const initHeaders = init?.headers;
        if (initHeaders) {
          const built = new Headers(initHeaders);
          built.forEach((value, key) => {
            headers[key] = value;
          });
        }
        calls.push({ path, headers });
        if (path === '/api/auth/csrf') {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ csrfToken: 'session-token' }),
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
      }),
    );

    await refreshCsrf();
    expect(calls[0]?.path).toBe('/api/auth/csrf');

    await postJson('/api/domains/cases', { domain: 'email', payload: {} });
    expect(calls[1]?.headers['x-csrf-token']).toBe('session-token');
  });
});
