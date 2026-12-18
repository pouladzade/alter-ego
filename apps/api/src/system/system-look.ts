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

interface DenyRule {
  command: string;
  subcommand?: string;
}

/** Commands that must never appear in a read-only look. Checked at load. */
export const DENIED_COMMANDS: readonly DenyRule[] = [
  { command: 'sudo' },
  { command: 'pkexec' },
  { command: 'su' },
  { command: 'rm' },
  { command: 'dd' },
  { command: 'mkfs' },
  { command: 'fdisk' },
  { command: 'parted' },
  { command: 'mount' },
  { command: 'umount' },
  { command: 'systemctl', subcommand: 'start' },
  { command: 'systemctl', subcommand: 'stop' },
  { command: 'systemctl', subcommand: 'restart' },
  { command: 'systemctl', subcommand: 'enable' },
  { command: 'systemctl', subcommand: 'disable' },
  { command: 'systemctl', subcommand: 'mask' },
];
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
          { command: 'systemctl', args: ['--user', '--failed', '--no-pager', '--plain'] },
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

export function deniedReason(step: CommandStep): string | null {
  for (const rule of DENIED_COMMANDS) {
    if (step.command !== rule.command) continue;
    if (rule.subcommand !== undefined && step.args[0] !== rule.subcommand) continue;
    return rule.subcommand === undefined ? `${step.command}` : `${step.command} ${rule.subcommand}`;
  }
  return null;
}

/**
 * The catalogue is checked against the deny list when this module loads, so a
 * future edit cannot slip a changing command past it.
 */
export function assertCatalogueClean(): void {
  for (const id of LOOK_IDS) {
    for (const step of stepsFor(id, 'systemd-placeholder').commands) {
      const denied = deniedReason(step);
      if (denied !== null) {
        throw new Error(`system look ${id} must not run ${denied}`);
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
        env: RUN_ENV,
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
export function defaultSystemRunner(): SystemRunner {
  return {
    run: (command, args, options) =>
      new Promise<RunResult>((resolve) => {
        execFile(
          command,
          [...args],
          { env: options.env, timeout: options.timeoutMs, maxBuffer: options.maxBuffer },
          (error, stdout, stderr) => {
            if (error === null) {
              resolve({
                available: true,
                ok: true,
                code: 0,
                timedOut: false,
                stdout: String(stdout),
                stderr: String(stderr),
              });
              return;
            }
            const code = (error as Error & { code?: number | string }).code;
            const killed = (error as Error & { killed?: boolean }).killed;
            if (code === 'ENOENT') {
              resolve({
                available: false,
                ok: false,
                code: null,
                timedOut: false,
                stdout: String(stdout),
                stderr: String(stderr),
              });
              return;
            }
            if (killed === true) {
              resolve({
                available: true,
                ok: false,
                code: null,
                timedOut: true,
                stdout: String(stdout),
                stderr: String(stderr),
              });
              return;
            }
            resolve({
              available: true,
              ok: false,
              code: typeof code === 'number' ? code : null,
              timedOut: false,
              stdout: String(stdout),
              stderr: String(stderr),
            });
          },
        );
      }),
  };
}

assertCatalogueClean();
