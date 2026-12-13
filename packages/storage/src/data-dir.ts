import os from 'node:os';
import path from 'node:path';
import { chmodSync, mkdirSync } from 'node:fs';

/**
 * Resolves the directory that holds persisted application state (SQLite
 * database, vault, logs). This lives outside the repository, under the OS
 * user-data directory, and can be overridden for tests and development via
 * the `ALTER_EGO_DATA_DIR` environment variable.
 */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.ALTER_EGO_DATA_DIR;
  if (override) {
    return override;
  }

  const home = os.homedir();

  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'alter-ego');
  }

  if (process.platform === 'win32') {
    const base = env.APPDATA ?? path.join(home, 'AppData', 'Roaming');
    return path.join(base, 'alter-ego');
  }

  const xdg = env.XDG_DATA_HOME;
  return path.join(xdg ?? path.join(home, '.local', 'share'), 'alter-ego');
}

/**
 * Creates the data directory (if absent) and enforces owner-only permissions
 * (0700) so application state — the SQLite database, session hashes, and the
 * vault — is never world-readable. This addresses the Stage 1 finding where
 * the directory could be created with default (umask) permissions.
 */
export function ensureDataDirPermissions(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}
