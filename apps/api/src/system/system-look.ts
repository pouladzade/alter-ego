import { execFile } from 'node:child_process';
import { readFile as readNodeFile } from 'node:fs/promises';
import { z } from 'zod';

const LOOK_IDS = [
  'overview',
  'disk',
  'memory',
  'busy',
  'services',
  'errors',
  'unit_log',
  'network',
  'updates',
  'boot',
] as const;
export type LookId = (typeof LOOK_IDS)[number];
export const lookSchema = z.enum(LOOK_IDS);

/** A unit name, never something that could read as an option. */
export const unitSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9@._-]{0,99}$/);

/** Every look runs under this environment and nothing else. */
const RUN_ENV: Record<string, string> = {
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  LANG: 'C.UTF-8',
};
const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 256 * 1024;

export const MAX_LOOK_TEXT = 12_000;
export const CUT_NOTE = 'Output cut after 12,000 characters.';

const NOT_AVAILABLE = 'not available on this computer';
const TIMED_OUT = 'timed out after 10 seconds';

export interface CommandStep {
  readonly command: string;
  readonly args: readonly string[];
  /** Extra environment for this one step, merged over the shared RUN_ENV. */
  readonly extraEnv?: Record<string, string>;
}

export interface FileStep {
  readonly path: string;
  readonly keys: readonly string[];
}

export interface RunOptions {
  env: Record<string, string>;
  timeoutMs: number;
  maxBuffer: number;
}

export interface RunResult {
  /** The command could not be found on this computer. */
  available: boolean;
  /** It ran and exited 0. */
  ok: boolean;
  /** Exit code; null when it was killed by the timeout or is missing. */
  code: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export interface SystemRunner {
  run(command: string, args: readonly string[], options: RunOptions): Promise<RunResult>;
}

export interface SystemFs {
  readFile(path: string): Promise<string>;
}

/**
 * The only command names a read-only look may run. Checked at load so a future
 * edit cannot slip a changing command past it.
 */
export const ALLOWED_COMMANDS: readonly string[] = [
  'apt',
  'df',
  'free',
  'ip',
  'journalctl',
  'lsblk',
  'ps',
  'swapon',
  'systemctl',
  'systemd-analyze',
  'uname',
  'uptime',
];

/** Words that change something; never allowed as an argument, in any position. */
const ACTION_WORDS: readonly string[] = [
  'start',
  'stop',
  'restart',
  'reload',
  'kill',
  'enable',
  'disable',
  'mask',
  'unmask',
  'isolate',
  'poweroff',
  'reboot',
  'halt',
  'suspend',
  'hibernate',
  'install',
  'remove',
  'purge',
  'upgrade',
  'update',
  'vacuum',
  'rotate',
  'set',
  'edit',
  'delete',
  'rm',
];

function argIsAction(arg: string): boolean {
  const bare = arg.replace(/^-+/, '');
  if (ACTION_WORDS.includes(bare)) return true;
  if (bare.startsWith('vacuum-')) return true;
  return bare === 'flush';
}
interface Steps {
  commands: readonly CommandStep[];
  files: readonly FileStep[];
  keepLines?: number;
}

const OS_RELEASE: FileStep = { path: '/etc/os-release', keys: ['NAME', 'VERSION'] };

/** The exact argument lists of one look. `unit_log` alone takes the unit name. */
function stepsFor(look: LookId, unit: string): Steps {
  switch (look) {
    case 'overview':
      return {
        commands: [
          { command: 'uname', args: ['-srm'] },
          { command: 'uptime', args: [] },
        ],
        files: [OS_RELEASE],
      };
    case 'disk':
      return {
        commands: [
          {
            command: 'df',
            args: [
              '-h',
              '-l',
              '--output=source,fstype,size,used,avail,pcent,target',
              '-x',
              'tmpfs',
              '-x',
              'devtmpfs',
              '-x',
              'squashfs',
              '-x',
              'overlay',
            ],
          },
          { command: 'lsblk', args: ['-o', 'NAME,SIZE,TYPE,MOUNTPOINTS'] },
        ],
        files: [],
      };
    case 'memory':
      return {
        commands: [
          { command: 'free', args: ['-h'] },
          { command: 'swapon', args: ['--show'] },
        ],
        files: [],
      };
    case 'busy':
      return {
        commands: [{ command: 'ps', args: ['-eo', 'pid,comm,%cpu,%mem', '--sort=-%cpu'] }],
        files: [],
        keepLines: 15,
      };
    case 'services':
      return {
        commands: [
          { command: 'systemctl', args: ['--failed', '--no-pager', '--plain'] },
          {
            command: 'systemctl',
            args: ['--user', '--failed', '--no-pager', '--plain'],
            extraEnv: { XDG_RUNTIME_DIR: `/run/user/${process.getuid?.() ?? ''}` },
          },
        ],
        files: [],
      };
    case 'errors':
      return {
        commands: [
          {
            command: 'journalctl',
            args: ['-p', 'err', '-b', '--no-pager', '-n', '150', '-o', 'short-iso'],
          },
        ],
        files: [],
      };
    case 'unit_log':
      return {
        commands: [
          {
            command: 'journalctl',
            args: ['-u', unit, '-b', '--no-pager', '-n', '150', '-o', 'short-iso'],
          },
          {
            command: 'journalctl',
            args: ['--user', '-u', unit, '-b', '--no-pager', '-n', '150', '-o', 'short-iso'],
          },
        ],
        files: [],
      };
    case 'network':
      return {
        commands: [
          { command: 'ip', args: ['-br', 'addr'] },
          { command: 'ip', args: ['route'] },
        ],
        files: [],
      };
    case 'updates':
      return {
        commands: [{ command: 'apt', args: ['list', '--upgradable'] }],
        files: [],
      };
    case 'boot':
      return {
        commands: [{ command: 'systemd-analyze', args: ['blame'] }],
        files: [],
        keepLines: 20,
      };
  }
}

export function refusedReason(step: CommandStep): string | null {
  const { command, args } = step;
  if (command.includes('/')) return `${command}: a bare command name, never a path`;
  if (!ALLOWED_COMMANDS.includes(command)) return `${command}: not a read-only command`;
  for (const arg of args) {
    if (argIsAction(arg)) return `${command} ${arg}`;
  }
  return null;
}

/**
 * The catalogue is checked against the allowlist when this module loads, so a
 * future edit cannot slip a changing command past it.
 */
export function assertCatalogueClean(): void {
  for (const id of LOOK_IDS) {
    for (const step of stepsFor(id, 'systemd-placeholder').commands) {
      const refused = refusedReason(step);
      if (refused !== null) {
        throw new Error(`system look ${id} must not run ${refused}`);
      }
    }
  }
}
export interface LookResult {
  text: string;
  cut: boolean;
}

export interface SystemLook {
  (look: LookId, unit: string | null): Promise<LookResult>;
}

function keepFirstLines(text: string, lines?: number): string {
  if (lines === undefined) return text;
  return text.split('\n').slice(0, lines).join('\n');
}

function textOf(command: string, result: RunResult, keepLines?: number): string {
  if (!result.available) return NOT_AVAILABLE;
  if (result.timedOut) return TIMED_OUT;
  const out = result.ok ? result.stdout : result.stderr;
  const shown = (result.ok ? keepFirstLines(out, keepLines) : out).trim();
  if (shown.length > 0) return shown;
  return result.ok ? '' : `exited with code ${result.code ?? 'unknown'}`;
}

async function fileText(readFile: SystemFs, file: FileStep): Promise<string> {
  let content: string;
  try {
    content = await readFile.readFile(file.path);
  } catch {
    return NOT_AVAILABLE;
  }
  const wanted = new Set(file.keys);
  return content
    .split('\n')
    .filter((line) => {
      const eq = line.indexOf('=');
      if (eq < 0) return false;
      return wanted.has(line.slice(0, eq));
    })
    .join('\n')
    .trim();
}

function joined(parts: readonly { label: string; text: string }[]): LookResult {
  const full = parts
    .filter((part) => part.text.length > 0)
    .map((part) => `${part.label}\n${part.text}`)
    .join('\n\n');
  if (full.length <= MAX_LOOK_TEXT) return { text: full, cut: false };
  return { text: `${full.slice(0, MAX_LOOK_TEXT)}\n\n${CUT_NOTE}`, cut: true };
}

export function createSystemLook(options: {
  runner: SystemRunner;
  readFile: SystemFs;
}): SystemLook {
  const { runner, readFile } = options;
  return async (look, unit) => {
    let wanted = '';
    if (look === 'unit_log') {
      const parsed = unitSchema.safeParse(unit);
      if (!parsed.success) {
        throw new Error('unit_log needs a unit name: letters, digits, @ . _ and - only');
      }
      wanted = parsed.data;
    }
    const { commands, files, keepLines } = stepsFor(look, wanted);
    const parts: { label: string; text: string }[] = [];
    for (const step of commands) {
      const label = [step.command, ...step.args].join(' ');
      const result = await runner.run(step.command, step.args, {
        env: { ...RUN_ENV, ...(step.extraEnv ?? {}) },
        timeoutMs: TIMEOUT_MS,
        maxBuffer: MAX_BUFFER,
      });
      parts.push({ label, text: textOf(step.command, result, keepLines) });
    }
    for (const file of files) {
      parts.push({ label: file.path, text: await fileText(readFile, file) });
    }
    return joined(parts);
  };
}

export function defaultSystemFs(): SystemFs {
  return {
    readFile: (path) => readNodeFile(path, 'utf8'),
  };
}
export interface ExecFileError extends Error {
  code?: string | number;
}

export type ExecFileCallback = (
  error: ExecFileError | null,
  stdout: string,
  stderr: string,
) => void;

export interface ExecChild {
  kill(signal: string): boolean;
}

export type ExecFileInvoker = (
  file: string,
  args: readonly string[],
  options: { env: Record<string, string>; maxBuffer: number },
  callback: ExecFileCallback,
) => ExecChild;

/** The real runner, injectable so tests never start a real process. */
const nodeExecFile: ExecFileInvoker = (file, args, options, callback) => {
  const child = execFile(
    file,
    [...args],
    { env: options.env, maxBuffer: options.maxBuffer },
    (error, stdout, stderr) => {
      callback(error as ExecFileError | null, String(stdout), String(stderr));
    },
  );
  return child as unknown as ExecChild;
};

export function defaultSystemRunner(invoke: ExecFileInvoker = nodeExecFile): SystemRunner {
  return {
    run: (command, args, options) =>
      new Promise<RunResult>((resolve) => {
        let settled = false;
        let child: ExecChild | null = null;
        let killer: ReturnType<typeof setTimeout> | null = null;

        const finish = (result: RunResult): void => {
          if (settled) return;
          settled = true;
          if (killer !== null) clearTimeout(killer);
          resolve(result);
        };

        const callback: ExecFileCallback = (error, stdout, stderr) => {
          if (error === null) {
            finish({
              available: true,
              ok: true,
              code: 0,
              timedOut: false,
              stdout: String(stdout),
              stderr: String(stderr),
            });
            return;
          }
          const code = error.code;
          if (code === 'ENOENT') {
            finish({
              available: false,
              ok: false,
              code: null,
              timedOut: false,
              stdout: String(stdout),
              stderr: String(stderr),
            });
            return;
          }
          if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            // The output hit maxBuffer; the tail is cut, not an error.
            finish({
              available: true,
              ok: true,
              code: 0,
              timedOut: false,
              stdout: String(stdout),
              stderr: String(stderr),
            });
            return;
          }
          finish({
            available: true,
            ok: false,
            code: typeof code === 'number' ? code : null,
            timedOut: false,
            stdout: String(stdout),
            stderr: String(stderr),
          });
        };

        try {
          child = invoke(
            command,
            [...args],
            { env: options.env, maxBuffer: options.maxBuffer },
            callback,
          );
        } catch {
          finish({
            available: false,
            ok: false,
            code: null,
            timedOut: false,
            stdout: '',
            stderr: '',
          });
          return;
        }

        if (settled) return;

        killer = setTimeout(() => {
          if (child !== null) {
            try {
              child.kill('SIGKILL');
            } catch {
              // The process is already gone; nothing left to end.
            }
          }
          finish({
            available: true,
            ok: false,
            code: null,
            timedOut: true,
            stdout: '',
            stderr: '',
          });
        }, options.timeoutMs + 1_000);
      }),
  };
}

assertCatalogueClean();
