import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchHealth } from './health';

describe('fetchHealth', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the parsed health report on a successful response', async () => {
    const report = {
      status: 'ok',
      version: '0.1.0',
      uptimeSeconds: 1,
      capabilities: {
        database: { available: true },
        fullTextSearch: { available: true },
        vectorSearch: { available: true },
        embedding: { available: false, reason: 'no local embedder' },
        provider: { available: false, reason: 'provider adapter not implemented' },
        browser: { available: false, reason: 'browser automation not implemented' },
      },
      setup: { databaseInitialized: true, migrationsApplied: 1 },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve(report),
      }),
    );

    const result = await fetchHealth();
    expect(result.status).toBe('ok');
    expect(result.capabilities.provider.available).toBe(false);
  });

  it('throws when the health request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await expect(fetchHealth()).rejects.toThrow(/500/);
  });
});
