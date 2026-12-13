import os from 'node:os';

/**
 * The named Codex permission profile used for every provider turn. It grants
 * exactly one per-run context directory read access and one copied binary-only
 * runtime directory write access; everything else — including the owner home
 * directory, `.codex/auth.json`, the OS tmp dirs, and the alter-ego data dir —
 * is denied. Network, apps, browser, computer-use, and MCP are disabled.
 */
export const NARROW_PROFILE = 'alter-ego-narrow';

/** Env var names that must never be passed to a provider child process. */
const SENSITIVE_ENV =
  /(API[_-]?KEY|ACCESS[_-]?KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PRIVATE[_-]?KEY|SESSION[_-]?TOKEN|BEARER|AUTH|COOKIE)/i;

export interface IsolationSpec {
  readonly contextDir: string;
  readonly runtimeDir: string;
  readonly homeDir: string;
  readonly dataDir: string | null;
}

export interface IsolationBuild {
  readonly args: string[];
  readonly env: NodeJS.ProcessEnv;
  readonly strippedEnvKeys: string[];
}

/**
 * Scrubs sensitive keys from a copy of the environment. The returned object is
 * a fresh record; the caller's process env is never mutated. A copied key is
 * reported so the caller can fail closed if it unexpectedly overlaps a needed
 * value.
 */
export function scrubEnv(source: NodeJS.ProcessEnv): {
  env: NodeJS.ProcessEnv;
  stripped: string[];
} {
  const env: NodeJS.ProcessEnv = {};
  const stripped: string[] = [];
  for (const [key, value] of Object.entries(source)) {
    if (SENSITIVE_ENV.test(key)) {
      stripped.push(key);
      continue;
    }
    if (value !== undefined) {
      env[key] = value;
    }
  }
  return { env, stripped };
}

/**
 * Builds the `codex app-server --stdio` arguments and a scrubbed environment
 * that reproduce the proven narrow isolation (see the Stage 4A spike). The
 * caller must fail closed if any of these settings fail to take effect.
 */
export function buildNarrowIsolation(spec: IsolationSpec): IsolationBuild {
  const { env, stripped } = scrubEnv(process.env);
  env.PWD = spec.contextDir;
  if (spec.dataDir) {
    env.ALTER_EGO_DATA_DIR = ''; // never let the child resolve the app data dir
  }

  const args = [
    'app-server',
    '--stdio',
    '--disable',
    'apps',
    '--disable',
    'browser_use',
    '--disable',
    'computer_use',
    '-c',
    `default_permissions="${NARROW_PROFILE}"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.:root="deny"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.:minimal="read"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.:tmpdir="deny"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.:slash_tmp="deny"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.${spec.contextDir}="read"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.${spec.runtimeDir}="write"`,
    '-c',
    `permissions.${NARROW_PROFILE}.filesystem.${spec.homeDir}="deny"`,
    '-c',
    `permissions.${NARROW_PROFILE}.network.enabled=false`,
    '-c',
    'mcp_servers.playwright.enabled=false',
    '-c',
    'sandbox_mode="read-only"',
    '-c',
    'web_search="disabled"',
    '-c',
    'approval_policy="on-request"',
  ];

  if (spec.dataDir) {
    args.push('-c', `permissions.${NARROW_PROFILE}.filesystem.${spec.dataDir}="deny"`);
  }

  return { args, env, strippedEnvKeys: stripped };
}

/**
 * True when an active thread's reported sandbox matches the intended narrow
 * isolation. `sandboxType` should be `workspaceWrite` (the write grant to the
 * binary-only runtime makes the effective sandbox writable even though the
 * config sandbox mode is read-only) with network access off and only the
 * runtime dir writable.
 */
export function isolationMatches(
  thread: {
    sandboxType: string | null;
    networkAccess: boolean | null;
    writableRoots: string[];
    activePermissionProfileId: string | null;
  },
  runtimeDir: string,
): boolean {
  return (
    thread.activePermissionProfileId === NARROW_PROFILE &&
    thread.sandboxType === 'workspaceWrite' &&
    thread.networkAccess === false &&
    thread.writableRoots.length === 1 &&
    thread.writableRoots[0] === runtimeDir
  );
}

export function homeDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.HOME ?? os.homedir();
}
