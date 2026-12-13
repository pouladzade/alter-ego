import { describe, it, expect } from 'vitest';
import {
  buildNarrowIsolation,
  isolationMatches,
  minimalDenyRoots,
  newProfileId,
  scrubEnv,
  verifyEffectiveConfig,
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
    // The data dir is inside the owner home, so it is covered by the home deny
    // and is NOT emitted as a nested deny (nested denies can make bwrap fail).
    expect(joined).not.toContain(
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

describe('minimalDenyRoots', () => {
  it('keeps only topmost ancestors and drops covered children', () => {
    expect(
      minimalDenyRoots([
        '/home/owner',
        '/home/owner/.local/share/alter-ego',
        '/home/owner/.local/share/alter-ego/codex-home',
      ]),
    ).toEqual(['/home/owner']);
  });

  it('keeps unrelated deny roots but drops a child nested under another root', () => {
    expect(
      minimalDenyRoots(['/home/owner', '/home/owner/.local/share/alter-ego', '/var/tmp/iso-home']),
    ).toEqual(['/home/owner', '/var/tmp/iso-home']);
  });

  it('never weakens the home deny even when the data dir is nested under it', () => {
    const roots = minimalDenyRoots(['/home/owner', '/home/owner/.local/share/alter-ego']);
    expect(roots).toContain('/home/owner');
    expect(roots.length).toBe(1);
  });
});

describe('verifyEffectiveConfig', () => {
  const profileId = 'alter-ego-test';

  function cleanConfig(): Record<string, unknown> {
    return {
      mcp_servers: {},
      apps: false,
      browser_use: false,
      computer_use: false,
      web_search: 'disabled',
      default_permissions: profileId,
      network_access: false,
    };
  }

  it('accepts a config with no MCP, disabled capabilities, and the right profile/network', () => {
    expect(verifyEffectiveConfig(cleanConfig(), profileId)).toEqual({ ok: true, reason: null });
  });

  it('blocks when an inherited MCP server is enabled', () => {
    const config = cleanConfig();
    config['mcp_servers'] = { evil: { command: 'x' } };
    const check = verifyEffectiveConfig(config, profileId);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain('MCP');
  });

  it('blocks when apps/browser/computer/web is not disabled', () => {
    for (const key of ['apps', 'browser_use', 'computer_use'] as const) {
      const config = cleanConfig();
      config[key] = true;
      const check = verifyEffectiveConfig(config, profileId);
      expect(check.ok).toBe(false);
      expect(check.reason).toContain(key);
    }
    const webConfig = cleanConfig();
    webConfig['web_search'] = 'enabled';
    expect(verifyEffectiveConfig(webConfig, profileId).ok).toBe(false);
  });

  it('blocks as unproven when a required field is not exposed', () => {
    const config = cleanConfig();
    delete config['mcp_servers'];
    const check = verifyEffectiveConfig(config, profileId);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain('unproven');
  });

  it('blocks when the active default profile does not match the generated id', () => {
    const config = cleanConfig();
    config['default_permissions'] = 'alter-ego-narrow';
    const check = verifyEffectiveConfig(config, profileId);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain('profile');
  });
});
