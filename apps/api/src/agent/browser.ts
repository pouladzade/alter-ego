import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

export interface BrowserConfig {
  /** Chrome profile that holds the owner's saved LinkedIn and Gmail sign-ins. */
  profileDir: string;
  port: number;
  chromePath: string | null;
}

export function browserConfig(env: NodeJS.ProcessEnv = process.env): BrowserConfig {
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  let chromePath: string | null = env['ALTER_EGO_CHROME_PATH'] ?? null;
  for (const dir of (env['PATH'] ?? '').split(delimiter)) {
    if (chromePath) break;
    for (const name of names) {
      const candidate = join(dir, name);
      if (dir && existsSync(candidate)) {
        chromePath = candidate;
        break;
      }
    }
  }
  return {
    profileDir:
      env['ALTER_EGO_BROWSER_PROFILE'] ?? join(homedir(), '.alter-ego', 'browser-profile'),
    port: Number(env['ALTER_EGO_BROWSER_PORT'] ?? 9222),
    chromePath,
  };
}

export function cdpEndpoint(config: BrowserConfig): string {
  return `http://127.0.0.1:${config.port}`;
}

async function isUp(config: BrowserConfig): Promise<boolean> {
  try {
    const res = await fetch(`${cdpEndpoint(config)}/json/version`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Makes sure the owner's own Chrome is running on the saved profile with a local
 * debug port, so the agent works in the already signed-in browser. Chrome is
 * started like a normal window (no automation flags) and left running.
 */
export async function ensureBrowser(config: BrowserConfig): Promise<void> {
  if (await isUp(config)) return;
  if (!config.chromePath) {
    throw new Error(
      'Chrome was not found. Install Chrome, or set ALTER_EGO_CHROME_PATH to its executable.',
    );
  }
  const child = spawn(
    config.chromePath,
    [`--user-data-dir=${config.profileDir}`, `--remote-debugging-port=${config.port}`],
    { detached: true, stdio: 'ignore' },
  );
  child.unref();
  for (let i = 0; i < 30; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    if (await isUp(config)) return;
  }
  throw new Error(`Chrome did not open its debug port ${config.port} within 15 seconds.`);
}
