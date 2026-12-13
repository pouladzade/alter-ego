import { describe, it, expect } from 'vitest';
import {
  buildNarrowIsolation,
  isolationMatches,
  newProfileId,
  scrubEnv,
} from '../src/provider/isolation';

describe('buildNarrowIsolation', () => {
  const spec = {
    contextDir: '/var/tmp/ctx',
    runtimeDir: '/var/tmp/rt',
    homeDir: '/home/owner',
    isolatedHome: '/var/tmp/iso-home',
    dataDir: '/home/owner/.local/share/alter-ego',
  };

  it('generates a fresh, unique profile id per build (never a stable name)', () => {
    const a = buildNarrowIsolation(spec);
    const b = buildNarrowIsolation(spec);
    expect(a.profileId).toMatch(/^alter-ego-[0-9a-f]{16}$/);
    expect(a.profileId).not.toBe(b.profileId);
  });

  it('denies home, isolated home, tmp, root, and data while granting only context/runtime', () => {
    const { args, profileId } = buildNarrowIsolation(spec);
    const joined = args.join('\n');
    expect(joined).toContain(`default_permissions="${profileId}"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem.:root="deny"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem.:tmpdir="deny"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem.:slash_tmp="deny"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem./home/owner="deny"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem./var/tmp/iso-home="deny"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem./var/tmp/ctx="read"`);
    expect(joined).toContain(`permissions.${profileId}.filesystem./var/tmp/rt="write"`);
    expect(joined).toContain(
      `permissions.${profileId}.filesystem./home/owner/.local/share/alter-ego="deny"`,
    );
  });

  it('points HOME and CODEX_HOME at the isolated home so no inherited config/auth is read', () => {
    const { env } = buildNarrowIsolation(spec);
    expect(env['HOME']).toBe(spec.isolatedHome);
    expect(env['CODEX_HOME']).toBe(spec.isolatedHome);
  });

  it('disables network, apps, browser, computer, and web search', () => {
    const { args, profileId } = buildNarrowIsolation(spec);
    const joined = args.join('\n');
    expect(joined).toContain(`permissions.${profileId}.network.enabled=false`);
    expect(joined).toContain('web_search="disabled"');
    expect(args).toContain('--disable');
    expect(args).toContain('apps');
    expect(args).toContain('browser_use');
    expect(args).toContain('computer_use');
  });

  it('does not rely on a stable MCP server name (inherited MCP is neutralized by isolated home)', () => {
    const { args } = buildNarrowIsolation(spec);
    // No mcp_servers.NAME.enabled flag and no --disable mcp; the isolated home
    // carries no inherited config, so no untrusted MCP server can start.
    expect(args.some((arg) => arg.includes('mcp_servers'))).toBe(false);
    expect(args).not.toContain('mcp');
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

describe('newProfileId', () => {
  it('is never the legacy stable profile name', () => {
    expect(newProfileId()).not.toBe('alter-ego-narrow');
  });
});

describe('isolationMatches', () => {
  const profileId = newProfileId();

  it('accepts a workspaceWrite sandbox with only the runtime writable and matching profile', () => {
    const ok = isolationMatches(
      {
        sandboxType: 'workspaceWrite',
        networkAccess: false,
        writableRoots: ['/var/tmp/rt'],
        activePermissionProfileId: profileId,
      },
      '/var/tmp/rt',
      profileId,
    );
    expect(ok).toBe(true);
  });

  it('rejects a mismatched, read-only, network-enabled, or extra-root sandbox', () => {
    // wrong profile id
    expect(
      isolationMatches(
        {
          sandboxType: 'workspaceWrite',
          networkAccess: false,
          writableRoots: ['/var/tmp/rt'],
          activePermissionProfileId: 'alter-ego-narrow',
        },
        '/var/tmp/rt',
        profileId,
      ),
    ).toBe(false);
    // read-only
    expect(
      isolationMatches(
        {
          sandboxType: 'readOnly',
          networkAccess: false,
          writableRoots: [],
          activePermissionProfileId: profileId,
        },
        '/var/tmp/rt',
        profileId,
      ),
    ).toBe(false);
    // network enabled
    expect(
      isolationMatches(
        {
          sandboxType: 'workspaceWrite',
          networkAccess: true,
          writableRoots: ['/var/tmp/rt'],
          activePermissionProfileId: profileId,
        },
        '/var/tmp/rt',
        profileId,
      ),
    ).toBe(false);
    // extra writable root
    expect(
      isolationMatches(
        {
          sandboxType: 'workspaceWrite',
          networkAccess: false,
          writableRoots: ['/var/tmp/rt', '/home/owner'],
          activePermissionProfileId: profileId,
        },
        '/var/tmp/rt',
        profileId,
      ),
    ).toBe(false);
  });
});
