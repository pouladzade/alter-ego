import { describe, expect, it } from 'vitest';
import type { ScheduleWhen } from '@alter-ego/shared';
import {
  AgentEventRepository,
  AgentTaskRepository,
  AuditRepository,
  EffectLedgerRepository,
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
  ScheduleRepository,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import { AgentService } from '../src/agent/agent.service';
import { buildScheduleTools } from '../src/agent/schedule-tools';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { ExpertLimits } from '../src/experts/expert-limits';
import { ExpertRegistry, defaultExpertSources } from '../src/experts/expert-registry';
import { ExpertsService } from '../src/experts/experts.service';
import { nextTime, tooLate, whenInWords } from '../src/schedules/schedule-time';
import { SchedulesService } from '../src/schedules/schedules.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
/** Thursday, 17 December 2026, in local time like the schedules themselves. */
const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute);
const DAILY: ScheduleWhen = {
  kind: 'weekly',
  days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
  time: '09:00',
};
const WEEKDAYS: ScheduleWhen = { ...DAILY, days: ['mon', 'tue', 'wed', 'thu', 'fri'] };

describe('the next time', () => {
  it('is later today, tomorrow, or after the weekend', () => {
    expect(nextTime(WEEKDAYS, at(17, 8), at(1, 0))).toEqual(at(17, 9));
    expect(nextTime(WEEKDAYS, at(17, 9), at(1, 0))).toEqual(at(18, 9));
    expect(nextTime(WEEKDAYS, at(18, 12), at(1, 0))).toEqual(at(21, 9));
    const thursdays: ScheduleWhen = { ...DAILY, days: ['thu'] };
    expect(nextTime(thursdays, at(17, 10), at(1, 0))).toEqual(at(24, 9));
  });

  it('keeps the hour when the clocks change', () => {
    for (const day of [new Date(2027, 2, 27, 12), new Date(2027, 9, 30, 12)]) {
      const next = nextTime(DAILY, day, day);
      expect([next?.getHours(), next?.getDate()]).toEqual([9, day.getDate() + 1]);
    }
  });

  it('counts hours from the start, and "once" is over afterwards', () => {
    const hours: ScheduleWhen = { kind: 'hours', every: 3 };
    expect(nextTime(hours, at(17, 8), at(17, 8))).toEqual(at(17, 11));
    expect(nextTime(hours, at(17, 15, 30), at(17, 8))).toEqual(at(17, 17));
    const once: ScheduleWhen = { kind: 'once', date: '2026-12-18', time: '18:30' };
    expect(nextTime(once, at(17, 8), at(17, 8))).toEqual(at(18, 18, 30));
    expect(nextTime(once, at(18, 18, 30), at(17, 8))).toBeNull();
  });

  it('makes up for a missed time, but not right before the next one', () => {
    expect(tooLate(at(17, 9), at(18, 9), at(17, 14))).toBe(false);
    expect(tooLate(at(17, 9), at(18, 9), at(18, 8, 30))).toBe(true);
    expect(tooLate(at(17, 9), null, at(18, 8, 30))).toBe(false);
  });

  it('reads like a sentence', () => {
    expect(whenInWords(DAILY)).toBe('Every day at 09:00');
    expect(whenInWords(WEEKDAYS)).toBe('Every weekday at 09:00');
    expect(whenInWords({ ...DAILY, days: ['thu', 'mon', 'sat'] })).toBe(
      'Every Monday, Thursday and Saturday at 09:00',
    );
    expect(whenInWords({ kind: 'hours', every: 1 })).toBe('Every hour');
    expect(whenInWords({ kind: 'once', date: '2026-12-18', time: '18:30' })).toBe(
      'Once, on 18 December 2026 at 18:30',
    );
  });
});

function setup() {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const time = { now: at(17, 8) };
  const clock = () => time.now;
  const records = new ExpertRepository(db);
  const registry = new ExpertRegistry(defaultExpertSources({}), records, clock);
  registry.reload();
  const rules = new LimitRuleRepository(db);
  const activity = new ExpertActivityRepository(db);
  const limits = new ExpertLimits(registry, records, rules, activity);
  const audit = new AuditRepository(db);
  const agent = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    audit,
    new EffectLedgerRepository(db),
    limits,
    clock,
  );
  const experts = new ExpertsService(
    registry,
    records,
    rules,
    activity,
    limits,
    audit,
    agent,
    clock,
  );
  // A runner that only notes that it was started.
  const runner = {
    state: 'idle' as 'idle' | 'running',
    stops: 0,
    starts: 0,
    asked: [] as string[],
    status: () => ({ state: runner.state, taskId: null }),
    startOnly: (_ctx: unknown, ids: readonly string[]) => {
      runner.starts += 1;
      runner.asked = [...ids];
      return { state: 'running' as const, taskId: null };
    },
  };
  const schedules = new SchedulesService(
    new ScheduleRepository(db),
    experts,
    agent,
    runner,
    audit,
    clock,
  );
  const tick = (now: Date): void => {
    time.now = now;
    schedules.tick();
  };
  const people = (when: ScheduleWhen = DAILY) =>
    schedules.create(OWNER, {
      expert: 'network',
      task: 'connect',
      input: { who: 'recruiters', count: 5 },
      when,
    });
  const only = () => schedules.list(OWNER)[0];
  return { db, time, agent, experts, runner, schedules, tick, people, only };
}

describe('schedules', () => {
  it('queues the task at its time, once, and gets the runner going', () => {
    const t = setup();
    const made = t.people();
    expect(made).toMatchObject({
      taskTitle: 'Connect with people',
      sentence: 'Every day at 09:00',
      on: true,
      nextAt: at(17, 9).toISOString(),
      blocked: null,
    });
    t.tick(at(17, 8, 59));
    expect(t.agent.list(OWNER)).toHaveLength(0);
    t.tick(at(17, 9));
    t.tick(at(17, 9, 1));
    expect(t.agent.list(OWNER).map((task) => task.payload)).toEqual([
      { expert: 'network', task: 'connect', input: { who: 'recruiters', count: 5 } },
    ]);
    expect(t.runner.starts).toBe(1);
    expect(t.only()).toMatchObject({
      nextAt: at(18, 9).toISOString(),
      lastNote: null,
      lastTask: { status: 'queued' },
    });
  });

  it('starts its own task only, not what the owner left in the queue', () => {
    const t = setup();
    t.agent.create(OWNER, { kind: 'gmail_read', payload: { query: 'invoice', maxResults: 5 } });
    t.people();
    t.tick(at(17, 9));
    expect(t.runner.asked).toEqual([t.only()?.lastTask?.id]);
  });

  it('says in the chat how it went, once', () => {
    const t = setup();
    t.people();
    t.tick(at(17, 9));
    const task = t.agent.claim().task;
    t.tick(at(17, 9, 5));
    const said = () => t.agent.listEvents(OWNER).filter((e) => e.type === 'assistant');
    expect(said()).toHaveLength(0);
    t.agent.complete(task?.id ?? '', { summary: 'Five invitations are out.' });
    t.tick(at(17, 9, 10));
    t.tick(at(17, 9, 11));
    expect(said().map((e) => e.text)).toEqual([
      '**Connect with people**, as planned. Five invitations are out.',
    ]);
    expect(said()[0]?.data).toEqual({ source: 'schedule', taskId: task?.id });
  });

  it('does not pile up while the last one is open, but gets it going again', () => {
    const t = setup();
    t.people();
    t.tick(at(17, 9));
    t.runner.stops = 1;
    t.tick(at(17, 9, 10));
    // The owner pressed Stop: what still waits stays where it is.
    expect(t.runner.starts).toBe(1);
    t.tick(at(18, 9));
    expect(t.agent.list(OWNER)).toHaveLength(1);
    expect(t.only()?.lastNote).toMatch(/still waits/);
    expect(t.runner.starts).toBe(2);
    t.agent.claim();
    t.tick(at(19, 9));
    expect(t.agent.list(OWNER)).toHaveLength(1);
    expect(t.only()?.lastNote).toMatch(/still running/);
  });

  it('tries again after a break, not every few seconds', () => {
    const t = setup();
    t.people();
    t.tick(at(17, 9));
    t.tick(at(17, 9, 2));
    expect(t.runner.starts).toBe(1);
    t.tick(at(17, 9, 6));
    expect(t.runner.starts).toBe(2);
  });

  it('holds everything while autopilot is off and does it once afterwards', () => {
    const t = setup();
    t.people();
    t.agent.updateSettings(OWNER, { paused: true });
    t.tick(at(17, 9));
    t.tick(at(19, 12));
    expect(t.agent.list(OWNER)).toHaveLength(0);
    expect(t.only()?.blocked).toMatch(/Autopilot is off/);
    t.agent.updateSettings(OWNER, { paused: false });
    t.tick(at(19, 13));
    t.tick(at(19, 14));
    expect(t.agent.list(OWNER)).toHaveLength(1);
    expect(t.only()?.nextAt).toBe(at(20, 9).toISOString());
  });

  it('never does more than the owner allows: an expert that is off stays off', () => {
    const t = setup();
    t.people();
    t.experts.switch(OWNER, 'network', false);
    t.tick(at(17, 9));
    expect(t.agent.list(OWNER)).toHaveLength(0);
    expect(t.runner.starts).toBe(0);
    expect(t.only()).toMatchObject({
      lastNote: 'Network is switched off.',
      nextAt: at(18, 9).toISOString(),
    });
  });

  it('waits for the next time when the count of today is used up, and starts after an OK', () => {
    const t = setup();
    t.experts.putLimit(OWNER, 'network', 'communicate', { mode: 'ask', perDay: 5 });
    t.people();
    t.tick(at(17, 9));
    expect(t.runner.starts).toBe(0);
    t.agent.approve(OWNER, t.agent.list(OWNER)[0]?.id ?? '');
    t.tick(at(17, 9, 1));
    expect(t.runner.starts).toBe(1);
  });

  it('refuses what cannot work: a wrong form, a time that is over, a single job', () => {
    const t = setup();
    const order = { expert: 'network', task: 'connect', input: { count: 5 }, when: DAILY };
    expect(() => t.schedules.create(OWNER, { ...order, input: { count: 'many' } })).toThrow(
      /count/,
    );
    const past: ScheduleWhen = { kind: 'once', date: '2026-12-16', time: '09:00' };
    expect(() => t.schedules.create(OWNER, { ...order, when: past })).toThrow(/already over/);
    expect(() => t.schedules.create(OWNER, { ...order, expert: 'jobs', task: 'apply' })).toThrow(
      /cannot be repeated/,
    );
    expect(() => t.schedules.create({ ...OWNER, principal: 'worker' }, order)).toThrow();
  });

  it('changes, switches off and deletes', () => {
    const t = setup();
    const { id } = t.people({ kind: 'once', date: '2026-12-17', time: '09:00' });
    t.tick(at(17, 9));
    expect(t.only()).toMatchObject({ on: false, nextAt: null });
    expect(() => t.schedules.change(OWNER, id, { on: true })).toThrow(/already over/);
    expect(t.schedules.change(OWNER, id, { when: WEEKDAYS })).toMatchObject({
      on: true,
      nextAt: at(18, 9).toISOString(),
    });
    expect(t.schedules.change(OWNER, id, { on: false }).nextAt).toBeNull();
    const input = { who: 'designers', count: 2 };
    expect(t.schedules.change(OWNER, id, { input, on: true })).toMatchObject({
      input,
      nextAt: at(18, 9).toISOString(),
    });
    expect(t.schedules.remove(OWNER, id)).toEqual([]);
  });

  it('goes with the role it belongs to', () => {
    const t = setup();
    const role = t.experts.createRole(
      OWNER,
      {
        name: 'Scout',
        duty: 'Looks for events.',
        sites: ['example.com'],
        may: [],
        icon: 'tool',
        mode: 'alone',
        perDay: 1,
      },
      true,
    );
    const [task] = role.tasks;
    t.schedules.create(OWNER, {
      expert: role.expert.id,
      task: task?.id ?? '',
      input: { what: 'Find events this week' },
      when: DAILY,
    });
    t.experts.removeRole(OWNER, role.expert.id);
    expect(t.schedules.list(OWNER)).toEqual([]);
  });

  it('can be used from the chat', () => {
    const t = setup();
    const tools = buildScheduleTools(OWNER, t.schedules);
    const run = (name: string, args: Record<string, unknown>) =>
      tools.find((tool) => tool.name === name)?.run(args) as Record<string, unknown>;
    const made = run('add_schedule', {
      expert: 'jobs',
      task: 'search',
      input: { keywords: 'platform engineer' },
      when: DAILY,
    });
    expect(made).toMatchObject({ title: 'Search jobs', when: 'Every day at 09:00', on: true });
    run('change_schedule', { id: made['id'], when: { kind: 'hours', every: 6 } });
    expect(t.only()?.sentence).toBe('Every 6 hours');
    expect(JSON.stringify(run('list_schedules', {}))).toContain('platform engineer');
    run('remove_schedule', { id: made['id'] });
    expect(t.schedules.list(OWNER)).toEqual([]);
    expect(tools.filter((tool) => tool.writes).map((tool) => tool.name)).toEqual([
      'add_schedule',
      'change_schedule',
      'remove_schedule',
    ]);
  });
});
