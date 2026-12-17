import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentEventRepository,
  AppMetaRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { clean } from '../src/problems/clean';
import { ProblemLog } from '../src/problems/problem-log';
import { ProblemsService } from '../src/problems/problems.service';
import { ProblemLogger } from '../src/problems/server-problems';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const folders: string[] = [];
afterEach(() => {
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'alter-ego-problems-'));
  folders.push(dir);
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const log = new ProblemLog(dir);
  const events = new AgentEventRepository(db);
  const service = new ProblemsService(log, events, new AppMetaRepository(db));
  const failed = (text: string, taskId: string | null = null): void => {
    events.append({ taskId, type: 'error', text, at: new Date().toISOString() });
  };
  return { log, service, failed };
}

describe('the problem log', () => {
  it('takes out what should not be passed on', () => {
    const text = clean(
      `Failed at ${homedir()}/x.ts for jane@example.test: GET https://a.test/p?token=abc#x key 0a1b2c3d4e5f60718293a4b5c6d7e8f9 browser_take_screenshot_of_the_whole_page`,
      500,
    );
    expect(text).toBe(
      'Failed at ~/x.ts for [email]: GET https://a.test/p key [key] browser_take_screenshot_of_the_whole_page',
    );
  });

  it('is a private file that survives damage and does not grow for ever', () => {
    const { log } = setup();
    log.addError(new TypeError('broken'), 'GET /api/tasks');
    expect(statSync(log.path).mode & 0o777).toBe(0o600);
    writeFileSync(log.path, `${readFileSync(log.path, 'utf8')}{"at":"half a li\n`);
    log.add('page', { message: 'second' });
    expect(log.read().map((p) => [p.source, p.message, p.where])).toEqual([
      ['server', 'TypeError: broken', 'GET /api/tasks'],
      ['page', 'second', null],
    ]);
    writeFileSync(log.path, 'x'.repeat(1024 * 1024 + 1));
    log.add('page', { message: 'third' });
    expect(statSync(log.path).size).toBeLessThan(500);
  });

  it('never breaks the app when it cannot write', () => {
    const { log } = setup();
    log.add('page', { message: 'first' });
    // A file where a folder should be.
    const blocked = new ProblemLog(log.path);
    expect(() => blocked.addError(new Error('cannot be written'))).not.toThrow();
  });

  it('hears what parts of the app write to the logger', () => {
    const { log } = setup();
    const logger = new ProblemLogger(log);
    logger.warn('no model', 'Embeddings');
    logger.error('bad file', 'at a.ts:1', 'Experts');
    logger.error(new Error('told by the filter'), 'ExceptionsHandler');
    expect(log.read().map((p) => [p.message, p.detail, p.where])).toEqual([
      ['no model', null, 'Embeddings'],
      ['bad file', 'at a.ts:1', 'Experts'],
    ]);
  });
});

describe('the list of problems', () => {
  it('shows the same problem once, from every source, newest first', async () => {
    const { log, service, failed } = setup();
    log.addError(new Error('disk full'), 'GET /api/x');
    // Times are in milliseconds; in the same one there is no newest.
    await new Promise((resolve) => setTimeout(resolve, 5));
    failed('hook error: e5009 is not in the latest snapshot.', 't1');
    failed('hook error: e7 is not in the latest snapshot.', 't2');
    failed('Task failed: stopped by the owner.', 't2');
    const list = service.list(OWNER);
    expect(list.map((p) => [p.source, p.count, p.fresh])).toEqual([
      ['agent', 2, true],
      ['server', 1, true],
    ]);
    expect(list[0]).toMatchObject({
      message: expect.stringContaining('e7') as string,
      where: 'task t2',
    });
  });

  it('remembers what the owner has seen, and only the owner may look', () => {
    const { service, failed } = setup();
    failed('one thing');
    expect(service.markSeen(OWNER).every((p) => !p.fresh)).toBe(true);
    const stranger = { ...OWNER, principal: 'agent' } as unknown as AuthorizationContext;
    expect(() => service.list(stranger)).toThrow();
  });

  it('does not let a looping page fill the file', () => {
    const { log, service } = setup();
    for (let i = 0; i < 100; i += 1) service.fromPage(OWNER, { message: `loop ${i}` });
    expect(log.read()).toHaveLength(30);
  });
});
