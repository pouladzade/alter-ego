import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { LogEntry, LogLevel } from '@alter-ego/shared';

/*
 * The log of the window, one file per day in its own folder. The app reads it together with
 * its own (Control, Log). A file, because the window must be able to write when the app does
 * not run, and also when it fails before it has a window.
 */

const KEEP_DAYS = 14;
const MESSAGE_CHARS = 2000;

/** Where the window keeps its sign-in and its log. */
export function windowDir(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env['ALTER_EGO_WINDOW_DIR'] ??
    join(env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'alter-ego-window')
  );
}

export function dayOf(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export class WindowLog {
  readonly dir: string;
  private cleaned = '';

  constructor(
    own: string = windowDir(),
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.dir = join(own, 'logs');
  }

  write(
    level: LogLevel,
    area: string,
    message: string,
    more: { data?: Record<string, unknown>; ms?: number } = {},
  ): void {
    try {
      const now = this.clock();
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const day = dayOf(now);
      if (this.cleaned !== day) this.removeOld(now, day);
      const entry: LogEntry = {
        at: now.toISOString(),
        level,
        source: 'window',
        area,
        message: plain(message).slice(0, MESSAGE_CHARS),
        ...(more.ms === undefined ? {} : { ms: Math.round(more.ms) }),
        ...(more.data
          ? { data: JSON.parse(plain(JSON.stringify(more.data))) as Record<string, unknown> }
          : {}),
      };
      appendFileSync(join(this.dir, `${day}.jsonl`), `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    } catch {
      // A log that cannot be written must not stop the window.
    }
  }

  private removeOld(now: Date, day: string): void {
    this.cleaned = day;
    const oldest = dayOf(new Date(now.getTime() - KEEP_DAYS * 86_400_000));
    for (const name of readdirSync(this.dir)) {
      const match = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name);
      if (match?.[1] !== undefined && match[1] < oldest)
        rmSync(join(this.dir, name), { force: true });
    }
  }
}

/** The home folder is not written down by name. */
function plain(text: string): string {
  return text.replaceAll(homedir(), '~');
}
