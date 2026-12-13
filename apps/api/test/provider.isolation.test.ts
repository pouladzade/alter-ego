import { describe, it, expect } from 'vitest';
import {
  buildNarrowIsolation,
  isolationMatches,
  NARROW_PROFILE,
  scrubEnv,
} from '../src/provider/isolation';

describe('buildNarrowIsolation', () => {
  const spec = {
    contextDir: '/var/tmp/ctx',
    runtimeDir: '/var/tmp/rt',
    homeDir: '/home/owner',
    dataDir: '/home/owner/.local/share/alter-ego',
  };

  it('denies home, tmp, and root while granting only the context/runtime dirs', () => {
    const { args } = buildNarrowIsolation(spec);
    const joined = args.join('\n');
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.filesystem.:root="deny"`);
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.filesystem.:tmpdir="deny"`);
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.filesystem.:slash_tmp="deny"`);
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.filesystem./home/owner="deny"`);
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.filesystem./var/tmp/ctx="read"`);
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.filesystem./var/tmp/rt="write"`);
    expect(joined).toContain(
      `permissions.${NARROW_PROFILE}.filesystem./home/owner/.local/share/alter-ego="deny"`,
    );
  });

  it('disables network, apps, browser, computer, MCP, and web search', () => {
    const { args } = buildNarrowIsolation(spec);
    const joined = args.join('\n');
    expect(joined).toContain(`permissions.${NARROW_PROFILE}.network.enabled=false`);
    expect(joined).toContain('mcp_servers.playwright.enabled=false');
    expect(joined).toContain('web_search="disabled"');
    expect(args).toContain('--disable');
    expect(args).toContain('apps');
    expect(args).toContain('browser_use');
    expect(args).toContain('computer_use');
  });

  it('requires the chatgpt account type via approval policy on-request', () => {
    const { args } = buildNarrowIsolation(spec);
    expect(args.join('\n')).toContain('approval_policy="on-request"');
  });

  it('scrubs sensitive environment keys', () => {
    const { env, stripped } = scrubEnv({
      OPENAI_API_KEY: 'sk-secret',
      SESSION_TOKEN: 'tok',
      HOME: '/home/owner',
    });
    expect(stripped).toContain('OPENAI_API_KEY');
    expect(stripped).toContain('SESSION_TOKEN');
    expect(env['OPENAI_API_KEY']).toBeUndefined();
    expect(env['HOME']).toBe('/home/owner');
  });
});

describe('isolationMatches', () => {
  it('accepts a workspaceWrite sandbox with only the runtime writable', () => {
    const ok = isolationMatches(
      {
        sandboxType: 'workspaceWrite',
        networkAccess: false,
        writableRoots: ['/var/tmp/rt'],
        activePermissionProfileId: NARROW_PROFILE,
      },
      '/var/tmp/rt',
    );
    expect(ok).toBe(true);
  });

  it('rejects a read-only or network-enabled or extra-root sandbox', () => {
    expect(
      isolationMatches(
        {
          sandboxType: 'readOnly',
          networkAccess: false,
          writableRoots: [],
          activePermissionProfileId: NARROW_PROFILE,
        },
        '/var/tmp/rt',
      ),
    ).toBe(false);
    expect(
      isolationMatches(
        {
          sandboxType: 'workspaceWrite',
          networkAccess: true,
          writableRoots: ['/var/tmp/rt'],
          activePermissionProfileId: NARROW_PROFILE,
        },
        '/var/tmp/rt',
      ),
    ).toBe(false);
    expect(
      isolationMatches(
        {
          sandboxType: 'workspaceWrite',
          networkAccess: false,
          writableRoots: ['/var/tmp/rt', '/home/owner'],
          activePermissionProfileId: NARROW_PROFILE,
        },
        '/var/tmp/rt',
      ),
    ).toBe(false);
  });
});
