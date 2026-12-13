import os from 'node:os';
import { randomBytes } from 'node:crypto';

/**
 * The permission profile is generated fresh per run (never a stable name), so a
 * profile of the same name in the owner's inherited Codex config can never be
 * merged into the provider's grants. The generated id is verified back from the
 * active thread before any personal data is written.
 */

/** Env var names that must never be passed to a provider child process. */
const SENSITIVE_ENV =
  /(API[_-]?KEY|ACCESS[_-]?KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PRIVATE[_-]?KEY|SESSION[_-]?TOKEN|BEARER|AUTH|COOKIE)/i;

export interface IsolationSpec {
  readonly contextDir: string;
  readonly runtimeDir: string;
  /** The real owner home directory, denied so the child cannot read owner files. */
  readonly homeDir: string;
  /** A fresh, owner-only directory used as HOME/CODEX_HOME so no inherited config/auth/MCP is read. */
  readonly isolatedHome: string;
  readonly dataDir: string | null;
}

export interface IsolationBuild {
  readonly args: string[];
  readonly env: NodeJS.ProcessEnv;
  readonly strippedEnvKeys: string[];
  /** The freshly generated profile id; must be verified against thread/start. */
  readonly profileId: string;
}

/** Generates a fresh per-run permission profile id. */
export function newProfileId(): string {
  return `alter-ego-${randomBytes(8).toString('hex')}`;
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
 * that reproduce the narrow isolation. Every setting uses a freshly generated
 * profile id, and HOME/CODEX_HOME point at a fresh isolated directory so the
 * child cannot inherit the owner's config (MCP servers, permission profiles) or
 * auth tokens. Codex CLI 0.177.4 has no `--disable mcp` and `mcp_servers={}`
 * does not clear inherited entries, so MCP is neutralized by the isolated home
 * (no inherited config to start any MCP server) rather than by name.
 */
export function buildNarrowIsolation(spec: IsolationSpec): IsolationBuild {
  const { env, stripped } = scrubEnv(process.env);
  const profileId = newProfileId();
  env.HOME = spec.isolatedHome;
  env.CODEX_HOME = spec.isolatedHome;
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
    `default_permissions="${profileId}"`,
    '-c',
    `permissions.${profileId}.filesystem.:root="deny"`,
    '-c',
    `permissions.${profileId}.filesystem.:minimal="read"`,
    '-c',
    `permissions.${profileId}.filesystem.:tmpdir="deny"`,
    '-c',
    `permissions.${profileId}.filesystem.:slash_tmp="deny"`,
    '-c',
    `permissions.${profileId}.filesystem.${spec.contextDir}="read"`,
    '-c',
    `permissions.${profileId}.filesystem.${spec.runtimeDir}="write"`,
    '-c',
    `permissions.${profileId}.filesystem.${spec.homeDir}="deny"`,
    '-c',
    `permissions.${profileId}.filesystem.${spec.isolatedHome}="deny"`,
    '-c',
    `permissions.${profileId}.network.enabled=false`,
    '-c',
    'sandbox_mode="read-only"',
    '-c',
    'web_search="disabled"',
    '-c',
    'approval_policy="on-request"',
  ];

  if (spec.dataDir) {
    args.push('-c', `permissions.${profileId}.filesystem.${spec.dataDir}="deny"`);
  }

  return { args, env, strippedEnvKeys: stripped, profileId };
}

/**
 * True when an active thread's reported sandbox matches the intended narrow
 * isolation. `sandboxType` should be `workspaceWrite` (the write grant to the
 * binary-only runtime makes the effective sandbox writable even though the
 * config sandbox mode is read-only) with network access off, only the runtime
 * dir writable, and the active profile matching the freshly generated id.
 */
export function isolationMatches(
  thread: {
    sandboxType: string | null;
    networkAccess: boolean | null;
    writableRoots: string[];
    activePermissionProfileId: string | null;
  },
  runtimeDir: string,
  profileId: string,
): boolean {
  return (
    thread.activePermissionProfileId === profileId &&
    thread.sandboxType === 'workspaceWrite' &&
    thread.networkAccess === false &&
    thread.writableRoots.length === 1 &&
    thread.writableRoots[0] === runtimeDir
  );
}

export function homeDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.HOME ?? os.homedir();
}
