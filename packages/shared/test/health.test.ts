import { describe, it, expect } from 'vitest';
import { healthReportSchema } from '../src/health';

describe('healthReportSchema', () => {
  it('accepts a valid health report', () => {
    const report = {
      status: 'ok',
      version: '0.1.0',
      uptimeSeconds: 12,
      capabilities: {
        database: { available: true },
        fullTextSearch: { available: true },
        vectorSearch: { available: true },
        embedding: { available: false, reason: 'no local embedder' },
        provider: { available: false, reason: 'not implemented' },
        browser: { available: false, reason: 'not implemented' },
        backup: { available: true },
        retention: { available: true },
      },
      setup: { databaseInitialized: true, migrationsApplied: 1 },
    };

    const parsed = healthReportSchema.parse(report);
    expect(parsed.status).toBe('ok');
    expect(parsed.capabilities.provider.available).toBe(false);
    expect(parsed.setup.migrationsApplied).toBe(1);
  });

  it('rejects a report missing required capability fields', () => {
    const invalid = { status: 'ok', version: '0.1.0' };
    expect(() => healthReportSchema.parse(invalid)).toThrow();
  });
});
