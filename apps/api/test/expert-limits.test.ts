import { describe, it, expect } from 'vitest';
import type { CreateAgentTaskInput, LimitTarget, LimitValues } from '@alter-ego/shared';
import {
  openDatabase,
  runMigrations,
  allMigrations,
  AgentEventRepository,
  AgentTaskRepository,
  AuditRepository,
  EffectLedgerRepository,
  ExpertRepository,
  LimitRuleRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { AgentService } from '../src/agent/agent.service';
import { createExpertLimits } from '../src/experts/expert-limits';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

const apply = (n: number): CreateAgentTaskInput => ({
  kind: 'linkedin_apply',
  payload: { jobUrl: `https://www.linkedin.com/jobs/view/${n}/`, answers: {} },
});
const mail = (to: string, body = 'Hello'): CreateAgentTaskInput => ({
  kind: 'gmail_send',
  payload: { to, subject: 'Hi', body },
});
const read: CreateAgentTaskInput = { kind: 'gmail_read', payload: { query: 'a', maxResults: 5 } };

function setup() {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const clock = { now: new Date('2026-12-15T10:00:00.000Z') };
  const at = (): string => clock.now.toISOString();
  const rules = new LimitRuleRepository(db);
  const experts = new ExpertRepository(db);
  const service = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    createExpertLimits(db, () => clock.now),
    () => clock.now,
  );
  service.updateSettings(OWNER, { pacingSeconds: 0 });
  const add = (input: CreateAgentTaskInput): string => service.create(OWNER, input).id;
  return {
    db,
    service,
    experts,
    add,
    at,
    advance: (seconds: number): void => {
      clock.now = new Date(clock.now.getTime() + seconds * 1000);
    },
    rule: (expert: string, effect: LimitTarget, values: LimitValues): void =>
      rules.put(expert, effect, values, 'owner', at()),
    held: (id: string) => service.list(OWNER).find((t) => t.id === id)?.held,
    /** Runs the next task to a confirmed end and returns its id. */
    send: (): string => {
      const { task, blocked } = service.claim();
      if (!task) throw new Error(`nothing to do: ${blocked}`);
      expect(service.permit(task.id)).toEqual({ ok: true });
      service.complete(task.id, {});
      return task.id;
    },
  };
}

describe('the limits of an expert, on real tasks', () => {
  it('lets applications and emails inside the starting limits go out without a question', () => {
    const f = setup();
    const ids = [f.add(apply(1)), f.add(mail('hr@example.test')), f.add(apply(2))];
    expect(ids.map((id) => f.held(id))).toEqual([undefined, undefined, undefined]);
    expect(ids.map(() => f.send())).toEqual(ids);
  });

  it('starts nothing for an expert that is switched off, and the others go on', () => {
    const f = setup();
    f.experts.setOn('jobs', false, f.at());
    const job = f.add(apply(1));
    const letter = f.add(mail('hr@example.test'));
    expect(f.send()).toBe(letter);
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'blocked' });
    expect(f.held(job)).toMatchObject({ kind: 'blocked' });
    expect(f.held(job)?.sentence).toContain('switched off');
  });

  it('stops a running task when its expert is switched off before the final button', () => {
    const f = setup();
    const id = f.add(apply(1));
    f.service.claim();
    f.experts.setOn('jobs', false, f.at());
    expect(f.service.permit(id).ok).toBe(false);
  });

  it('stops a second click, too, once the expert is switched off', () => {
    const f = setup();
    const id = f.add(apply(1));
    f.service.claim();
    expect(f.service.permit(id).ok).toBe(true);
    f.experts.setOn('jobs', false, f.at());
    expect(f.service.permit(id).ok).toBe(false);
  });

  it('waits for the OK when a rule asks, without holding up other tasks', () => {
    const f = setup();
    f.rule('email', 'communicate', { mode: 'ask' });
    const letter = f.add(mail('hr@example.test'));
    const job = f.add(apply(1));
    expect(f.held(letter)?.kind).toBe('ask');
    expect(f.send()).toBe(job);
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'needs_owner' });

    const allowed = f.service.approve(OWNER, letter);
    expect(allowed.held).toBeUndefined();
    expect(allowed.approvedAt).toBe(f.at());
    expect(f.send()).toBe(letter);
  });

  it('takes an OK for one task only, and only from the owner', () => {
    const f = setup();
    f.rule('email', 'communicate', { mode: 'ask' });
    const first = f.add(mail('a@example.test'));
    const second = f.add(mail('b@example.test'));
    expect(() => f.service.approve({ ...OWNER, principal: 'worker' }, first)).toThrow();
    f.service.approve(OWNER, first);
    expect(f.send()).toBe(first);
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'needs_owner' });
    expect(f.held(second)?.kind).toBe('ask');
    expect(() => f.service.approve(OWNER, first)).toThrow(/only queued/);
  });

  it('never lets an OK pass a block, the pause or the autopilot switch', () => {
    const f = setup();
    f.rule('email', 'communicate', { mode: 'blocked' });
    const letter = f.add(mail('a@example.test'));
    f.service.approve(OWNER, letter);
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'blocked' });

    f.rule('email', 'communicate', { mode: 'alone' });
    f.service.updateSettings(OWNER, { pacingSeconds: 60 });
    f.add(apply(1));
    f.send();
    const last = f.add(mail('b@example.test'));
    f.service.approve(OWNER, last);
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'pacing' });
    f.advance(61);
    f.service.updateSettings(OWNER, { paused: true });
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'paused' });
  });

  it('shows that a task needs the OK even during the pause', () => {
    const f = setup();
    f.service.updateSettings(OWNER, { pacingSeconds: 600 });
    f.rule('email', 'communicate', { mode: 'ask' });
    f.add(apply(1));
    f.send();
    const letter = f.add(mail('a@example.test'));
    expect(f.held(letter)?.kind).toBe('ask');
    expect(f.held(f.add(apply(2)))).toBeUndefined();
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'pacing' });
  });

  it('checks a rule that became stricter while the task was running', () => {
    const f = setup();
    const id = f.add(mail('a@example.test'));
    f.service.claim();
    f.rule('email', 'communicate', { mode: 'ask' });
    expect(f.service.permit(id).ok).toBe(false);
  });

  it('counts each expert by itself, inside the one total', () => {
    const f = setup();
    f.rule('jobs', 'submit', { mode: 'alone', perDay: 1 });
    f.add(apply(1));
    const second = f.add(apply(2));
    f.send();
    expect(f.held(second)?.kind).toBe('limit');
    expect(f.service.claim()).toMatchObject({ task: null, blocked: 'daily_cap' });
    const letter = f.add(mail('a@example.test'));
    expect(f.send()).toBe(letter);
    // The next day it goes by itself; nobody had to be asked.
    f.advance(86_400);
    expect(f.send()).toBe(second);
  });

  it('lets the owner allow one more after the total is used up', () => {
    const f = setup();
    f.service.updateSettings(OWNER, { dailyCap: 1 });
    f.add(apply(1));
    f.send();
    const extra = f.add(apply(2));
    const other = f.add(apply(3));
    expect(f.held(extra)?.kind).toBe('limit');
    f.service.approve(OWNER, extra);
    expect(f.send()).toBe(extra);
    expect(f.held(other)?.kind).toBe('limit');
  });

  it('sends alone only to the recipients in the rule', () => {
    const f = setup();
    f.rule('email', 'communicate', { mode: 'alone', recipients: ['hr@example.test'] });
    const stranger = f.add(mail('someone@example.test'));
    const known = f.add(mail('HR@example.test'));
    expect(f.held(stranger)?.kind).toBe('ask');
    expect(f.send()).toBe(known);
  });

  it('asks about a stranger even when the count is used up as well', () => {
    const f = setup();
    f.rule('email', 'communicate', { mode: 'alone', perDay: 1, recipients: ['hr@example.test'] });
    f.add(mail('hr@example.test'));
    f.send();
    expect(f.held(f.add(mail('someone@example.test')))?.kind).toBe('ask');
  });

  it('holds everything that goes out when the total is blocked, but reading goes on', () => {
    const f = setup();
    new LimitRuleRepository(f.db).putTotal(
      { mode: 'blocked', perDay: 20, minSecondsBetween: 0, breakAfter: { count: 10, minutes: 15 } },
      'owner',
      f.at(),
    );
    const job = f.add(apply(1));
    const look = f.add(read);
    expect(f.held(job)?.kind).toBe('blocked');
    expect(f.service.claim().task?.id).toBe(look);
  });
});
