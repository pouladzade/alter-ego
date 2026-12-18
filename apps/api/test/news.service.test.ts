import { describe, expect, it } from 'vitest';
import {
  AgentTaskRepository,
  AppMetaRepository,
  AuditRepository,
  ChecksRepository,
  ExpertRepository,
  ScheduleRepository,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import { ExpertRegistry, defaultExpertSources } from '../src/experts/expert-registry';
import { NewsService, changeStamp } from '../src/news/news.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};

const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute);

/** A lone message with the address of one inbox entry. */
function message(id: string): Record<string, unknown> {
  return {
    from: `S${id}`,
    subject: `Subject ${id}`,
    summary: `Summary ${id}`,
    date: 'yesterday',
    link: `https://mail.google.com/mail/u/0/#inbox/${id}/`,
    latest_message_at: '2026-12-17T09:00:00.000Z',
  };
}

function setup(start: Date = at(17, 9)) {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const time = { now: start };
  const clock = () => time.now;
  const records = new ExpertRepository(db);
  const registry = new ExpertRegistry(defaultExpertSources({}), records, clock);
  registry.reload();
  const schedules = new ScheduleRepository(db);
  const tasks = new AgentTaskRepository(db);
  const meta = new AppMetaRepository(db);
  const audit = new AuditRepository(db);
  const checks = new ChecksRepository(db);
  const news = new NewsService(checks, schedules, tasks, registry, meta, audit, clock);

  const makeSchedule = (): string =>
    schedules.create(
      {
        expert: 'email',
        task: 'read',
        input: {},
        when: { kind: 'hours', every: 6 },
        nextAt: time.now.toISOString(),
      },
      time.now.toISOString(),
    ).id;

  const finish = (
    scheduleId: string,
    status: 'succeeded' | 'failed',
    result: Record<string, unknown> | null,
  ): string => {
    const task = tasks.create('expert_task', { expert: 'email', task: 'read', input: {} });
    tasks.markRunning(task.id);
    tasks.finish(task.id, status, result, status === 'failed' ? 'it failed' : null);
    schedules.noteStarted(scheduleId, task.id);
    return task.id;
  };

  const run = (
    scheduleId: string,
    seen: Iterable<string>,
    result: Record<string, unknown>,
  ): ReturnType<NewsService['recordFinish']> => {
    const id = finish(scheduleId, 'succeeded', result);
    return news.recordFinish(id, new Set(seen));
  };

  const checksSeen = (scheduleId: string): number => checks.seenKeys(scheduleId).size;

  return { db, news, schedules, tasks, meta, time, makeSchedule, finish, run, checksSeen };
}

describe('checks that remember', () => {
  it('gives an unchanged inbox news once, and a new mail once', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const seen = [
      'https://mail.google.com/mail/u/0/#inbox/m1/',
      'https://mail.google.com/mail/u/0/#inbox/m2',
    ];
    const inbox = { messages: [message('m1'), message('m2')] };

    expect(t.run(schedule, seen, inbox)).toEqual({ added: 2, skipped: 0 });
    expect(t.news.list(OWNER).items).toHaveLength(2);

    // The same run again: everything is known, nothing is news.
    expect(t.run(schedule, seen, inbox)).toEqual({ added: 0, skipped: 0 });
    expect(t.news.list(OWNER).items).toHaveLength(2);

    // A new mail appears once.
    const withNew = { messages: [message('m1'), message('m2'), message('m3')] };
    expect(
      t.run(schedule, [...seen, 'https://mail.google.com/mail/u/0/#inbox/m3'], withNew),
    ).toEqual({
      added: 1,
      skipped: 0,
    });
    expect(t.news.list(OWNER).items.map((n) => n.title)).toContain('Subject m3');
  });

  it('a failed run loses nothing', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    t.finish(schedule, 'failed', null);
    // The runner never calls recordFinish on failure; even if it did, nothing is remembered.
    expect(t.news.list(OWNER).items).toEqual([]);
    expect(t.checksSeen(schedule)).toBe(0);
  });

  it('an address the gate never saw is not news', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const inbox = { messages: [message('m1'), message('m2')] };
    const seen = ['https://mail.google.com/mail/u/0/#inbox/m1/'];
    expect(t.run(schedule, seen, inbox)).toEqual({ added: 1, skipped: 1 });
    expect(t.news.list(OWNER).items.map((n) => n.title)).toEqual(['Subject m1']);
  });

  it('an address off the expert’s sites is not news', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const offsite = t.run(schedule, [], {
      messages: [
        {
          from: 'X',
          subject: 'Off',
          summary: 'off',
          date: 'today',
          link: 'https://other.example/inbox/off/',
        },
      ],
    });
    expect(offsite).toEqual({ added: 0, skipped: 1 });
    expect(t.news.list(OWNER).items).toEqual([]);
  });

  it('quiet hours move show_from to the morning', () => {
    const t = setup(at(17, 23));
    const schedule = t.makeSchedule();
    t.run(schedule, ['https://mail.google.com/mail/u/0/#inbox/night/'], {
      messages: [message('night')],
    });
    // Found at 23:00, shown from the end of quiet hours: tomorrow 07:00.
    expect(t.news.list(OWNER).items).toEqual([]);
    t.time.now = at(18, 7);
    expect(t.news.list(OWNER).items.map((n) => n.title)).toEqual(['Subject night']);
  });

  it('deleting the schedule deletes its memory', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    t.run(schedule, ['https://mail.google.com/mail/u/0/#inbox/gone/'], {
      messages: [message('gone')],
    });
    expect(t.news.list(OWNER).items).toHaveLength(1);
    expect(t.news.list(OWNER).checks).toHaveLength(1);
    t.schedules.remove(schedule);
    expect(t.news.list(OWNER).items).toEqual([]);
    expect(t.news.list(OWNER).checks).toEqual([]);
  });

  it('leaves the result untold when every reported item was skipped', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const id = t.finish(schedule, 'succeeded', { messages: [message('m1')] });
    // Nothing was seen, so the one item is skipped and nothing is remembered.
    expect(t.news.recordFinish(id, new Set())).toEqual({ added: 0, skipped: 1 });
    // Still untold: its result reaches the conversation instead of a quiet "nothing new".
    expect(t.tasks.untold().map((task) => task.id)).toContain(id);
  });

  it('marks the result told when something is remembered or nothing was skipped', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const seen = ['https://mail.google.com/mail/u/0/#inbox/m1/'];
    const id = t.finish(schedule, 'succeeded', { messages: [message('m1')] });
    t.news.recordFinish(id, new Set(seen));
    expect(t.tasks.untold().map((task) => task.id)).not.toContain(id);
  });

  it('counts a new reply in a thread already seen as news again', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const seen = ['https://mail.google.com/mail/u/0/#inbox/thread/'];
    const first = { ...message('thread'), latest_message_at: '2026-12-17T09:00:00.000Z' };
    expect(t.run(schedule, seen, { messages: [first] })).toEqual({ added: 1, skipped: 0 });
    // Same thread, later message: the key includes the latest message time, so it is news again.
    const second = { ...first, latest_message_at: '2026-12-17T10:30:00.000Z' };
    expect(t.run(schedule, seen, { messages: [second] })).toEqual({ added: 1, skipped: 0 });
    expect(t.news.list(OWNER).items).toHaveLength(2);
  });

  it('dismisses only the ids the panel sends', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const seen = [
      'https://mail.google.com/mail/u/0/#inbox/m1/',
      'https://mail.google.com/mail/u/0/#inbox/m2/',
    ];
    t.run(schedule, seen, { messages: [message('m1'), message('m2')] });
    const [first, second] = t.news.list(OWNER).items;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(() => t.news.dismissAll(OWNER, { ids: [] })).toThrow();
    expect(() => t.news.dismissAll(OWNER, null)).toThrow();
    t.news.dismissAll(OWNER, { ids: [first?.id ?? ''] });
    expect(t.news.list(OWNER).items.map((n) => n.id)).toEqual([second?.id]);
  });

  it('ignores a change value that is not a full date and time', () => {
    const t = setup();
    const schedule = t.makeSchedule();
    const seen = ['https://mail.google.com/mail/u/0/#inbox/thread/'];
    const today = { ...message('thread'), latest_message_at: '10:30 AM' };
    expect(t.run(schedule, seen, { messages: [today] })).toEqual({ added: 1, skipped: 0 });
    // The next day the page shows a date instead of a time: the same thread, not news.
    const later = { ...today, latest_message_at: 'Dec 17' };
    expect(t.run(schedule, seen, { messages: [later] })).toEqual({ added: 0, skipped: 0 });
  });

  it('reads a full date and time to the minute only', () => {
    expect(changeStamp('2026-12-17T10:30:59.000Z')).toBe('2026-12-17T10:30');
    expect(changeStamp('2026-12-17 10:30')).toBe('2026-12-17T10:30');
    expect(changeStamp('Dec 17')).toBeUndefined();
    expect(changeStamp(42)).toBeUndefined();
  });
});
