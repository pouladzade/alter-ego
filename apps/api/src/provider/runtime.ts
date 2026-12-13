import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import type { Dirent } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveDataDir } from '@alter-ego/storage';

/**
 * The only top-level entries copied from the Codex standalone install into a
 * fresh per-run runtime directory. `auth.json`, `config.toml`, tokens, logs,
 * and history are never copied — only the executable and its binary resources.
 */
const RUNTIME_ENTRIES: readonly string[] = [
  'bin',
  'codex-resources',
  'codex-path',
  'codex-package.json',
];

/** Env var that overrides the Codex standalone install used to build runtimes. */
const SOURCE_ENV = 'ALTER_EGO_CODEX_RUNTIME_SOURCE';

/** Default standalone install root (the parent of `bin/codex`). */
function defaultSource(env: NodeJS.ProcessEnv): string {
  const home = env.HOME ?? os.homedir();
  return path.join(home, '.codex', 'packages', 'standalone', 'current');
}

function hasBinary(sourceDir: string): boolean {
  return existsSync(path.join(sourceDir, 'bin', 'codex'));
}

/**
 * Locates a Codex standalone install that can be copied into a fresh runtime.
 * Returns null when no supported source exists, which keeps the provider
 * unavailable rather than falling back to a less isolated launch.
 */
export function discoverCodexSource(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = env[SOURCE_ENV];
  if (override && hasBinary(override)) {
    return override;
  }
  const candidate = defaultSource(env);
  if (hasBinary(candidate)) {
    return candidate;
  }
  return null;
}

export interface PreparedRuntime {
  readonly runtimeDir: string;
  readonly binaryPath: string;
}

/**
 * Copies a binary-only Codex runtime into a fresh, owner-only directory. This
 * is required so the home directory (which holds `.codex/auth.json`) can be
 * denied for tool access while the runtime still has a writable location for
 * its own state. Never copies OAuth auth/config/token.
 */
export function prepareRuntime(sourceDir: string, parentDir: string): PreparedRuntime {
  const runtimeDir = mkdtempSync(path.join(parentDir, 'codex-runtime-'));
  chmodSync(runtimeDir, 0o700);
  for (const entry of RUNTIME_ENTRIES) {
    const from = path.join(sourceDir, entry);
    if (!existsSync(from)) {
      continue;
    }
    cpSync(from, path.join(runtimeDir, entry), { recursive: true, dereference: true });
  }
  const binaryPath = path.join(runtimeDir, 'bin', 'codex');
  if (!existsSync(binaryPath)) {
    throw new Error(`prepared runtime is missing its binary: ${binaryPath}`);
  }
  // Preserve executable bits (cpSync does not always preserve the mode).
  chmodSync(binaryPath, 0o755);
  return { runtimeDir, binaryPath };
}

/** Creates a fresh, owner-only context directory for one run. */
export function prepareContextDir(parentDir: string): string {
  const contextDir = mkdtempSync(path.join(parentDir, 'alter-ego-context-'));
  chmodSync(contextDir, 0o700);
  return contextDir;
}

/**
 * Resolves the persistent, isolated Codex home used by every provider run. It
 * lives under the application data directory (`<dataDir>/codex-home`) — a
 * location separate from the owner's normal `~/.codex` — so the child cannot
 * inherit the owner's `config.toml`, permission profiles, MCP servers, or
 * `auth.json`. Codex login for the provider is owner-initiated against this
 * home (e.g. `CODEX_HOME=<path> codex login`); no auth tokens are ever copied or
 * scraped.
 */
export function isolatedCodexHome(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveDataDir(env), 'codex-home');
}

/** Creates the isolated Codex home (if absent) and enforces owner-only 0700. */
export function ensureIsolatedCodexHome(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (lstatSync(dir).isSymbolicLink()) {
    throw new Error('isolated Codex home must be a real directory, not a symlink');
  }
  chmodSync(dir, 0o700);
  return dir;
}

/** A config file name that could enable MCP servers, apps, or extra permissions. */
function isConfigFileName(name: string): boolean {
  return (
    name.endsWith('.toml') ||
    name.endsWith('.yaml') ||
    name.endsWith('.yml') ||
    name === 'config.json' ||
    name === 'mcp.json' ||
    name === 'settings.json' ||
    name === 'AGENTS.md' ||
    name === 'SKILL.md'
  );
}

const CONFIG_DIR_NAMES = new Set(['mcp', 'plugins', 'marketplaces', 'skills', 'hooks', 'agents']);

/**
 * Recursively finds unexpected config files inside the isolated Codex home.
 * The isolated home is persistent and owner-writable, so it could later acquire
 * a `config.toml` (or MCP/app config) that would be inherited by every launch.
 * Any such file — or any `mcp` config directory, or any symlink (which could
 * point outside the isolated home at the owner's real auth/config) — is
 * reported so the caller can fail closed before starting the app-server, even
 * for a preflight. `auth.json` (written by owner-initiated login) is the only
 * expected config-ish file and is never flagged, unless it is a symlink. Only
 * relative entry paths are returned; file contents are never read or logged.
 */
export function unexpectedIsolatedHomeConfigFiles(dir: string): string[] {
  const unexpected: string[] = [];
  const walk = (current: string, rel: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      // An unreadable subtree cannot be proven free of inherited config.
      unexpected.push(rel || '.');
      return;
    }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      // A symlink (including a symlinked auth.json) could point outside the
      // isolated home — at the owner's real auth.json or config — so it is
      // always rejected, never followed.
      if (entry.isSymbolicLink()) {
        unexpected.push(childRel);
        continue;
      }
      if (entry.isDirectory()) {
        if (CONFIG_DIR_NAMES.has(entry.name)) {
          unexpected.push(childRel);
          continue;
        }
        walk(path.join(current, entry.name), childRel);
        continue;
      }
      if (entry.isFile() && entry.name !== 'auth.json' && isConfigFileName(entry.name)) {
        unexpected.push(childRel);
      }
    }
  };
  walk(dir, '');
  return unexpected;
}

/** Recursively removes a run-scoped directory; used to wipe context/runtime. */
export function wipeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

/** True when `dir` is a directory (used by tests to assert wipe completion). */
export function dirExists(dir: string): boolean {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** The per-run scratch root (under /var/tmp, outside the owner data dir). */
export function scratchRoot(): string {
  return '/var/tmp';
}
