import os from 'node:os';
import path from 'node:path';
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

/** True when `child` is `parent` or a descendant of it (lexical, no fs calls). */
function isSameOrDescendant(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Collapses a list of filesystem deny paths to the minimal set of deny roots.
 * Denying a parent directory already covers every descendant, and emitting a
 * nested deny (e.g. denying the owner home AND the app data dir inside it, then
 * the isolated Codex home inside that) can make bwrap fail. This keeps the
 * topmost ancestors only, without weakening the home/app-data deny: a covered
 * child is still denied because its ancestor remains in the set.
 */
export function minimalDenyRoots(roots: readonly string[]): string[] {
  const result: string[] = [];
  for (const root of roots) {
    const covered = result.some((existing) => isSameOrDescendant(root, existing));
    if (covered) {
      continue;
    }
    for (let i = result.length - 1; i >= 0; i -= 1) {
      const existing = result[i];
      if (existing !== undefined && isSameOrDescendant(existing, root)) {
        result.splice(i, 1);
      }
    }
    result.push(root);
  }
  return result;
}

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
    `permissions.${profileId}.network.enabled=false`,
    '-c',
    'sandbox_mode="read-only"',
    '-c',
    'web_search="disabled"',
    '-c',
    'approval_policy="on-request"',
  ];

  // Deny roots collapse to topmost ancestors: the owner home, the app data dir
  // (when outside the home), and the isolated home (when outside the data dir).
  // Nested denies of a covered child would otherwise make bwrap fail.
  const denyRoots = [spec.homeDir];
  if (spec.dataDir) {
    denyRoots.push(spec.dataDir);
  }
  denyRoots.push(spec.isolatedHome);
  for (const denyRoot of minimalDenyRoots(denyRoots)) {
    args.push('-c', `permissions.${profileId}.filesystem.${denyRoot}="deny"`);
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

/* -------------------------------------------------------------------------- */
/* Effective config verification (config/read)                                */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when a collection (object or array) has no entries. */
function isEmptyCollection(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  if (isRecord(value)) {
    return Object.keys(value).length === 0;
  }
  return false;
}

/** True when a config flag is affirmatively disabled (false, 0, "disabled", …). */
function isDisabledFlag(value: unknown): boolean {
  if (value === false || value === 0) {
    return true;
  }
  if (typeof value === 'string') {
    const v = value.toLowerCase();
    return v === 'disabled' || v === 'off' || v === 'false' || v === 'never';
  }
  return false;
}

export interface EffectiveConfigCheck {
  readonly ok: boolean;
  readonly reason: string | null;
}

/**
 * Verifies that the effective config reported by `config/read` reflects the
 * narrow isolation we requested: no enabled MCP servers, apps/browser/computer/
 * web all disabled, the freshly generated default profile active, and network
 * off. This is fail-closed: any required field the config does not expose is
 * reported as `ok: false` (isolation unproven) so the adapter blocks rather than
 * assuming MCP or other capabilities are disabled. The reason never includes
 * config values or credentials, only field names and pass/fail states.
 *
 * The exact `config/read` key mapping must be confirmed by the opt-in live
 * smoke (owner login); until then an unproven field correctly blocks the
 * provider instead of claiming isolation.
 */
export function verifyEffectiveConfig(config: unknown, profileId: string): EffectiveConfigCheck {
  if (!isRecord(config)) {
    return { ok: false, reason: 'config/read did not return a config object' };
  }

  const mcp = config['mcp_servers'];
  if (mcp === undefined) {
    return { ok: false, reason: 'config/read did not expose mcp_servers; isolation unproven' };
  }
  if (!isEmptyCollection(mcp)) {
    return { ok: false, reason: 'config/read shows enabled MCP servers' };
  }

  for (const key of ['apps', 'browser_use', 'computer_use'] as const) {
    const value = config[key];
    if (value === undefined) {
      return { ok: false, reason: `config/read did not expose ${key}; isolation unproven` };
    }
    if (!isDisabledFlag(value)) {
      return { ok: false, reason: `config/read shows ${key} not disabled` };
    }
  }

  const webSearch = config['web_search'];
  if (webSearch === undefined) {
    return { ok: false, reason: 'config/read did not expose web_search; isolation unproven' };
  }
  if (!isDisabledFlag(webSearch)) {
    return { ok: false, reason: 'config/read shows web_search not disabled' };
  }

  if (config['default_permissions'] !== profileId) {
    return {
      ok: false,
      reason: 'config/read default_permissions does not match the generated profile id',
    };
  }

  const network = config['network_access'] ?? config['network'];
  if (network === undefined) {
    return { ok: false, reason: 'config/read did not expose network setting; isolation unproven' };
  }
  if (!isDisabledFlag(network)) {
    return { ok: false, reason: 'config/read shows network not disabled' };
  }

  return { ok: true, reason: null };
}
