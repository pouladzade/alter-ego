import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { CodexProviderAdapter } from '../src/provider/provider-adapter';
import { discoverCodexSource } from '../src/provider/runtime';

/**
 * Live smoke test (synthetic only). Skipped unless the owner explicitly opts in
 * with ALTER_EGO_LIVE_PROVIDER_TEST=1, because it makes a real ChatGPT turn.
 * It writes a random synthetic marker into the per-run context directory and
 * asserts the provider can read exactly that marker — no personal data.
 */
const ENABLED = process.env.ALTER_EGO_LIVE_PROVIDER_TEST === '1';

describe.skipIf(!ENABLED)('live provider smoke (synthetic marker only)', () => {
  it('reads a synthetic marker from the scoped context directory', async () => {
    if (!discoverCodexSource()) {
      throw new Error('no Codex standalone install found; cannot run live smoke');
    }
    const marker = `SYN-${randomBytes(8).toString('hex')}`;
    const adapter = new CodexProviderAdapter();
    try {
      const response = await adapter.call(
        {
          kind: 'chat',
          prompt: 'Read the context.md file and output its exact contents verbatim, nothing else.',
          context: marker,
        },
        new AbortController().signal,
      );
      expect(response.text).toContain(marker);
    } finally {
      adapter.dispose();
    }
  }, 180000);
});
