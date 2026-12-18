import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuditRepository, allMigrations, openDatabase, runMigrations } from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import type { SystemForChat } from '../src/agent/system-tools';
import { buildSystemTools } from '../src/agent/system-tools';
import { SystemService } from '../src/system/system.service';
import type {
  ExecFileInvoker,
  LookId,
  RunResult,
  SystemFs,
  SystemRunner,
} from '../src/system/system-look';
import {
  ALLOWED_COMMANDS,
  CUT_NOTE,
  MAX_LOOK_TEXT,
  assertCatalogueClean,
  createSystemLook,
  defaultSystemRunner,
  refusedReason,
  unitSchema,
} from '../src/system/system-look';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

const WORKER: AuthorizationContext = {
  principal: 'worker',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

const ok = (stdout = 'line one\nline two'): RunResult => ({
  available: true,
  ok: true,
  code: 0,
  timedOut: false,
  stdout,
  stderr: '',
});

function makeRunner(): {
  runner: SystemRunner;
  calls: { command: string; args: string[] }[];
} {
  const calls: { command: string; args: string[] }[] = [];
  const runner: SystemRunner = {
    run: (command, args) => {
      calls.push({ command, args: [...args] });
      return Promise.resolve(ok());
    },
  };
  return { runner, calls };
}

const readNothing: SystemFs = {
  readFile: () => Promise.resolve('NAME="Example"\nVERSION="1"\nID=example'),
};

describe('the system look catalogue', () => {
  const expected: Record<Exclude<LookId, 'unit_log'>, { command: string; args: string[] }[]> = {
    overview: [
      { command: 'uname', args: ['-srm'] },
      { command: 'uptime', args: [] },
    ],
    disk: [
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
    memory: [
      { command: 'free', args: ['-h'] },
      { command: 'swapon', args: ['--show'] },
    ],
    busy: [{ command: 'ps', args: ['-eo', 'pid,comm,%cpu,%mem', '--sort=-%cpu'] }],
    services: [
      { command: 'systemctl', args: ['--failed', '--no-pager', '--plain'] },
      { command: 'systemctl', args: ['--user', '--failed', '--no-pager', '--plain'] },
    ],
    errors: [
      {
        command: 'journalctl',
        args: ['-p', 'err', '-b', '--no-pager', '-n', '150', '-o', 'short-iso'],
      },
    ],
    network: [
      { command: 'ip', args: ['-br', 'addr'] },
      { command: 'ip', args: ['route'] },
    ],
    updates: [{ command: 'apt', args: ['list', '--upgradable'] }],
    boot: [{ command: 'systemd-analyze', args: ['blame'] }],
  };

  for (const [look, commands] of Object.entries(expected)) {
    it(`runs the exact argument lists of ${look}`, async () => {
      const { runner, calls } = makeRunner();
      const run = createSystemLook({ runner, readFile: readNothing });
      await run(look as Exclude<LookId, 'unit_log'>, null);
      expect(calls).toEqual(commands.map((c) => ({ command: c.command, args: c.args })));
    });
  }

  it('runs journalctl with the unit, once for the system and once for the user', async () => {
    const { runner, calls } = makeRunner();
    const run = createSystemLook({ runner, readFile: readNothing });
    await run('unit_log', 'nginx.service');
    expect(calls).toEqual([
      {
        command: 'journalctl',
        args: ['-u', 'nginx.service', '-b', '--no-pager', '-n', '150', '-o', 'short-iso'],
      },
      {
        command: 'journalctl',
        args: ['--user', '-u', 'nginx.service', '-b', '--no-pager', '-n', '150', '-o', 'short-iso'],
      },
    ]);
  });

  it('gives every command the narrow environment, the timeout and the buffer', async () => {
    const seen: Record<string, unknown>[] = [];
    const runner: SystemRunner = {
      run: (_command, _args, options) => {
        seen.push(options as unknown as Record<string, unknown>);
        return Promise.resolve(ok());
      },
    };
    const run = createSystemLook({ runner, readFile: readNothing });
    await run('memory', null);
    for (const options of seen) {
      expect(options['env']).toEqual({
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        LANG: 'C.UTF-8',
      });
      expect(options['timeoutMs']).toBe(10_000);
      expect(options['maxBuffer']).toBe(256 * 1024);
    }
  });

  it('adds XDG_RUNTIME_DIR to the user systemctl step only', async () => {
    const seen: Record<string, unknown>[] = [];
    const runner: SystemRunner = {
      run: (_command, _args, options) => {
        seen.push(options as unknown as Record<string, unknown>);
        return Promise.resolve(ok());
      },
    };
    const run = createSystemLook({ runner, readFile: readNothing });
    await run('services', null);
    expect(seen.map((options) => options['env'])).toEqual([
      { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C.UTF-8' },
      {
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        LANG: 'C.UTF-8',
        XDG_RUNTIME_DIR: `/run/user/${process.getuid?.() ?? ''}`,
      },
    ]);
  });
});

describe('the unit name', () => {
  it('accepts a real unit and refuses shell, paths, empty and too-long names', async () => {
    expect(unitSchema.safeParse('nginx.service').success).toBe(true);
    for (const bad of ['ssh;rm -rf /', '../x', '', 'a'.repeat(101), '-f', '--since=1']) {
      expect(unitSchema.safeParse(bad).success, bad).toBe(false);
    }

    const run = createSystemLook({ runner: makeRunner().runner, readFile: readNothing });
    await expect(run('unit_log', 'ssh;rm -rf /')).rejects.toThrow(/unit name/);
    await expect(run('unit_log', '../x')).rejects.toThrow(/unit name/);
    await expect(run('unit_log', '')).rejects.toThrow(/unit name/);
    await expect(run('unit_log', 'a'.repeat(101))).rejects.toThrow(/unit name/);
  });
});

describe('the output text', () => {
  it('cuts the combined text to 12,000 characters and says so', async () => {
    const runner: SystemRunner = {
      run: () => Promise.resolve(ok('x'.repeat(30_000))),
    };
    const run = createSystemLook({ runner, readFile: readNothing });
    const out = await run('network', null);
    expect(out.cut).toBe(true);
    expect(out.text.endsWith(CUT_NOTE)).toBe(true);
    expect(out.text.length).toBe(MAX_LOOK_TEXT + 2 + CUT_NOTE.length);
  });

  it('reports a missing command and a timeout per command', async () => {
    const byCommand: Record<string, RunResult> = {
      free: { available: false, ok: false, code: null, timedOut: false, stdout: '', stderr: '' },
      swapon: { available: true, ok: false, code: null, timedOut: true, stdout: '', stderr: '' },
    };
    const runner: SystemRunner = {
      run: (command) => Promise.resolve(byCommand[command] ?? ok()),
    };
    const run = createSystemLook({ runner, readFile: readNothing });
    const out = await run('memory', null);
    expect(out.text).toContain('free -h\nnot available on this computer');
    expect(out.text).toContain('swapon --show\ntimed out after 10 seconds');
  });
});

describe('the allowlist', () => {
  it('holds for the whole catalogue and refuses changing commands', () => {
    expect(() => assertCatalogueClean()).not.toThrow();

    for (const command of ALLOWED_COMMANDS) {
      expect(refusedReason({ command, args: [] }), command).toBeNull();
    }

    expect(refusedReason({ command: 'systemctl', args: ['--failed'] })).toBeNull();
    expect(refusedReason({ command: 'apt', args: ['list', '--upgradable'] })).toBeNull();

    expect(refusedReason({ command: 'systemctl', args: ['--user', 'stop', 'x'] })).toContain(
      'systemctl stop',
    );
    expect(refusedReason({ command: '/usr/bin/rm', args: [] })).not.toBeNull();
    expect(refusedReason({ command: 'mkfs.ext4', args: [] })).not.toBeNull();
    expect(refusedReason({ command: 'systemctl', args: ['kill', 'x'] })).not.toBeNull();
    expect(refusedReason({ command: 'journalctl', args: ['--vacuum-size=1M'] })).not.toBeNull();
  });
});

describe('defaultSystemRunner', () => {
  const options = {
    env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C.UTF-8' },
    timeoutMs: 10_000,
    maxBuffer: 256 * 1024,
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports ENOENT as not available', async () => {
    const invoker: ExecFileInvoker = (_file, _args, _opts, callback) => {
      const error = Object.assign(new Error('spawn df ENOENT'), { code: 'ENOENT' });
      callback(error, '', '');
      return { kill: () => false };
    };
    const runner = defaultSystemRunner(invoker);
    const result = await runner.run('df', ['-h', '-l'], options);
    expect(result).toEqual({
      available: false,
      ok: false,
      code: null,
      timedOut: false,
      stdout: '',
      stderr: '',
    });
  });

  it('keeps the received stdout and treats maxBuffer as a cut, not an error', async () => {
    const stdout = 'y'.repeat(1_000);
    const invoker: ExecFileInvoker = (_file, _args, _opts, callback) => {
      const error = Object.assign(new Error('stdio maxBuffer exceeded'), {
        code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
      });
      callback(error, stdout, '');
      return { kill: () => false };
    };
    const runner = defaultSystemRunner(invoker);
    const result = await runner.run('journalctl', ['-n', '150'], options);
    expect(result.ok).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(result.stdout).toBe(stdout);
  });

  it('sends SIGKILL and resolves timed out at once when the child ignores SIGTERM', async () => {
    vi.useFakeTimers();
    const kill = vi.fn(() => true);
    const invoker: ExecFileInvoker = () => ({ kill });
    const runner = defaultSystemRunner(invoker);

    const pending = runner.run('df', ['-h', '-l'], options);
    await vi.advanceTimersByTimeAsync(11_000);
    const result = await pending;

    expect(kill).toHaveBeenCalledWith('SIGKILL');
    expect(result).toEqual({
      available: true,
      ok: false,
      code: null,
      timedOut: true,
      stdout: '',
      stderr: '',
    });
  });
});

describe('the system_look chat tool', () => {
  it('writes the audit event with the look id and unit, never the output', () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const service = new SystemService(new AuditRepository(db));
    service.audit('unit_log', 'nginx.service');

    const rows = db
      .prepare('SELECT action, target_type, target_id, reason FROM audit_log')
      .all() as {
      action: string;
      target_type: string;
      target_id: string;
      reason: string | null;
    }[];
    expect(rows).toEqual([
      {
        action: 'system.look',
        target_type: 'system_look',
        target_id: 'unit_log',
        reason: 'nginx.service',
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain('output');
  });

  it('returns the text marked as data from this computer', async () => {
    const audited: { look: string; unit: string | null }[] = [];
    const system: SystemForChat = {
      audit: (look, unit) => {
        audited.push({ look, unit });
      },
      look: () => Promise.resolve({ text: 'kernel 6.8', cut: false }),
    };
    const tools = buildSystemTools(OWNER, system);
    const tool = tools.find((t) => t.name === 'system_look');
    if (!tool) throw new Error('no system_look tool');

    const out = (await tool.run({ look: 'overview' })) as {
      computer: boolean;
      look: string;
      unit: string | null;
      text: string;
      cut: boolean;
    };
    expect(out).toEqual({
      computer: true,
      look: 'overview',
      unit: null,
      text: 'kernel 6.8',
      cut: false,
    });
    expect(audited).toEqual([{ look: 'overview', unit: null }]);
    expect(tool.writes).toBeUndefined();
  });

  it('runs the look before writing the audit row', async () => {
    const order: string[] = [];
    const system: SystemForChat = {
      look: () => {
        order.push('look');
        return Promise.resolve({ text: 'kernel 6.8', cut: false });
      },
      audit: () => {
        order.push('audit');
      },
    };
    const tools = buildSystemTools(OWNER, system);
    const tool = tools.find((t) => t.name === 'system_look');
    if (!tool) throw new Error('no system_look tool');

    await tool.run({ look: 'overview' });
    expect(order).toEqual(['look', 'audit']);
  });

  it('refuses a non-owner context and writes no audit row', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db, allMigrations);
    const service = new SystemService(new AuditRepository(db));
    const tools = buildSystemTools(WORKER, service);
    const tool = tools.find((t) => t.name === 'system_look');
    if (!tool) throw new Error('no system_look tool');

    const pending = tool.run({ look: 'overview' }) as Promise<unknown>;
    await expect(pending).rejects.toThrow('only the owner principal');

    const count = db.prepare('SELECT COUNT(*) AS count FROM audit_log').get() as {
      count: number;
    };
    expect(count.count).toBe(0);
  });
});
