import { describe, it, expect } from 'vitest';
import type { AgentTask, CreateAgentTaskInput } from '@alter-ego/shared';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentTaskRepository,
  AuditRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

const APPLY: CreateAgentTaskInput = {
  kind: 'linkedin_apply',
  payload: { jobUrl: 'https://www.linkedin.com/jobs/view/1/', answers: {} },
};
const READ: CreateAgentTaskInput = {
  kind: 'gmail_read',
  payload: { query: 'from:ionos', maxResults: 5 },
};

function fixture(start = '2026-12-15T10:00:00.000Z') {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const repo = new AgentTaskRepository(db);
  const audit = new AuditRepository(db);
  const clock = { now: new Date(start) };
  const service = new AgentService(repo, audit, () => clock.now);
  const advance = (seconds: number): void => {
    clock.now = new Date(clock.now.getTime() + seconds * 1000);
  };
  /** Runs one claimed task to success, stamping finish time from the repo. */
  const claimAndSucceed = (): string => {
    const id = claimed(service).id;
    // Repository stamps real wall-clock time; align it with the fake clock.
    service.complete(id, {});
    db.prepare('UPDATE agent_task SET finished_at = ? WHERE id = ?').run(
      clock.now.toISOString(),
      id,
    );
    return id;
  };
  return { service, repo, audit, db, clock, advance, claimAndSucceed };
}

function claimed(service: AgentService): AgentTask {
  const { task } = service.claim();
  if (!task) throw new Error('expected a claimable task');
  return task;
}

describe('AgentService queue', () => {
  it('claims the oldest queued task and allows only one running task', () => {
    const f = fixture();
    const first = f.service.create(OWNER, READ);
    f.service.create(OWNER, READ);
    const claim = f.service.claim();
    expect(claim.task?.id).toBe(first.id);
    expect(claim.task?.status).toBe('running');
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'busy' });
  });

  it('reports an empty queue', () => {
    const f = fixture();
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'empty' });
  });

  it('only the owner can queue, cancel, or change settings', () => {
    const f = fixture();
    const worker: AuthorizationContext = { ...OWNER, principal: 'worker' };
    expect(() => f.service.create(worker, READ)).toThrow();
    expect(() => f.service.updateSettings(worker, { paused: true })).toThrow();
  });

  it('cancels only queued tasks', () => {
    const f = fixture();
    const t = f.service.create(OWNER, READ);
    expect(f.service.cancel(OWNER, t.id).status).toBe('cancelled');
    const t2 = f.service.create(OWNER, READ);
    f.service.claim();
    expect(() => f.service.cancel(OWNER, t2.id)).toThrow(/only queued/);
  });

  it('refuses to complete a task that is not running', () => {
    const f = fixture();
    const t = f.service.create(OWNER, READ);
    expect(() => f.service.complete(t.id, {})).toThrow(/not running/);
  });
});

describe('AgentService limits', () => {
  it('returns nothing while paused', () => {
    const f = fixture();
    f.service.create(OWNER, READ);
    f.service.updateSettings(OWNER, { paused: true });
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'paused' });
    f.service.updateSettings(OWNER, { paused: false });
    expect(f.service.claim().task).not.toBeNull();
  });

  it('enforces the pacing gap between submissions but not between reads', () => {
    const f = fixture();
    f.service.create(OWNER, APPLY);
    f.service.create(OWNER, APPLY);
    f.claimAndSucceed();
    f.advance(30);
    const blocked = f.service.claim();
    expect(blocked).toMatchObject({ task: null, blocked: 'pacing' });
    expect(blocked.retryAfterSeconds).toBe(30);
    f.advance(30);
    expect(f.service.claim().task).not.toBeNull();
  });

  it('lets a read run ahead of a pacing-blocked submission', () => {
    const f = fixture();
    f.service.create(OWNER, APPLY);
    f.service.create(OWNER, APPLY);
    f.claimAndSucceed();
    const read = f.service.create(OWNER, READ);
    f.advance(5);
    expect(f.service.claim().task?.id).toBe(read.id);
  });

  it('stops at the daily cap and resets at UTC midnight', () => {
    const f = fixture('2026-12-15T22:00:00.000Z');
    f.service.updateSettings(OWNER, { dailyCap: 2, pacingSeconds: 0 });
    for (let i = 0; i < 3; i++) f.service.create(OWNER, APPLY);
    f.claimAndSucceed();
    f.advance(10);
    f.claimAndSucceed();
    f.advance(10);
    const capped = f.service.claim();
    expect(capped).toMatchObject({ task: null, blocked: 'daily_cap' });
    expect(capped.retryAfterSeconds).toBe(7180);
    f.advance(7200);
    expect(f.service.claim().task).not.toBeNull();
  });

  it('takes a break after breakAfter submissions in a row', () => {
    const f = fixture();
    f.service.updateSettings(OWNER, {
      pacingSeconds: 60,
      breakAfter: 3,
      breakMinutes: 15,
      dailyCap: 50,
    });
    for (let i = 0; i < 5; i++) f.service.create(OWNER, APPLY);
    for (let i = 0; i < 3; i++) {
      f.claimAndSucceed();
      f.advance(61);
    }
    const onBreak = f.service.claim();
    expect(onBreak).toMatchObject({ task: null, blocked: 'break' });
    expect(onBreak.retryAfterSeconds).toBeGreaterThan(0);
    f.advance(15 * 60);
    expect(f.service.claim().task).not.toBeNull();
  });

  it('pauses everything when the agent reports a site warning', () => {
    const f = fixture();
    f.service.create(OWNER, APPLY);
    f.service.create(OWNER, READ);
    const task = claimed(f.service);
    f.service.fail(task.id, 'LinkedIn security checkpoint', true);
    const settings = f.service.getSettings(OWNER);
    expect(settings.paused).toBe(true);
    expect(settings.pausedReason).toContain('security checkpoint');
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'paused' });
  });

  it('a plain failure does not pause and does not count as a submission', () => {
    const f = fixture();
    f.service.create(OWNER, APPLY);
    f.service.create(OWNER, APPLY);
    const task = claimed(f.service);
    f.service.fail(task.id, 'form field missing', false);
    expect(f.service.getSettings(OWNER).paused).toBe(false);
    expect(f.service.claim().task).not.toBeNull();
  });

  it('records an audit entry for each transition', () => {
    const f = fixture();
    const t = f.service.create(OWNER, READ);
    f.service.claim();
    f.service.complete(t.id, { found: 1 });
    const actions = f.audit.list().map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining(['agent_task.queued', 'agent_task.started', 'agent_task.succeeded']),
    );
  });
});
