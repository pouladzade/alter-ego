import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WindowLog, windowDir } from '../src/log';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('the log of the window', () => {
  it('writes one private line per entry and forgets days older than two weeks', () => {
    const own = mkdtempSync(join(tmpdir(), 'alter-ego-window-'));
    dirs.push(own);
    mkdirSync(join(own, 'logs'));
    writeFileSync(join(own, 'logs', '2026-11-20.jsonl'), '');
    const log = new WindowLog(own, () => new Date('2026-12-17T10:00:00'));
    log.write('error', 'crash', `A page ended: crashed in ${homedir()}`, {
      ms: 3.2,
      data: { exitCode: 133 },
    });
    expect(readdirSync(join(own, 'logs'))).toEqual(['2026-12-17.jsonl']);
    const file = join(own, 'logs', '2026-12-17.jsonl');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      level: 'error',
      source: 'window',
      area: 'crash',
      message: 'A page ended: crashed in ~',
      ms: 3,
      data: { exitCode: 133 },
    });
  });

  it('never stops the window when it cannot write', () => {
    const own = mkdtempSync(join(tmpdir(), 'alter-ego-window-'));
    dirs.push(own);
    writeFileSync(join(own, 'blocked'), '');
    expect(() => new WindowLog(join(own, 'blocked')).write('info', 'app', 'x')).not.toThrow();
  });

  it('lies where the window keeps its sign-in', () => {
    expect(windowDir({ ALTER_EGO_WINDOW_DIR: '/a' })).toBe('/a');
    expect(windowDir({ XDG_CONFIG_HOME: '/c' })).toBe('/c/alter-ego-window');
  });
});
