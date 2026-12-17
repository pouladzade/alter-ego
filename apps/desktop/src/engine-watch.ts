import { execFile } from 'node:child_process';
import { readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Engine } from './looks';

const LOOK_MS = 3000;

/** Looks now and then whether the engine answers. It never belongs to the window. */
export function watchEngine(address: URL, onLook: (engine: Engine) => void): void {
  const look = async (): Promise<void> => {
    const answers = await fetch(new URL('/api/health', address), {
      signal: AbortSignal.timeout(2000),
    }).then(
      (res) => res.ok,
      () => false,
    );
    onLook(answers ? 'up' : 'down');
    setTimeout(() => void look(), LOOK_MS);
  };
  void look();
}

/** Asks the desktop session to run the app; see tools/desktop. */
export function startEngine(): void {
  execFile('systemctl', ['--user', 'start', 'alter-ego.service'], () => undefined);
}

/** The folder of the version this window belongs to. */
export const ownVersion = realpathSync(resolve(__dirname, '..', '..', '..'));

/** The folder of the installed version, or null when nothing is installed. */
export function installedVersion(): string | null {
  const app = process.env['ALTER_EGO_APP_DIR'] ?? join(homedir(), '.local', 'lib', 'alter-ego');
  // A window that is started from a checkout is never replaced.
  if (!ownVersion.startsWith(join(app, 'releases'))) return null;
  try {
    return readlinkSync(join(app, 'current'));
  } catch {
    return null;
  }
}
