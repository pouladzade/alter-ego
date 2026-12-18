import { describe, it, expect } from 'vitest';
import {
  allMigrations,
  ChecksRepository,
  ExpertRepository,
  openDatabase,
  runMigrations,
  ScheduleRepository,
} from '../src';
import type { DatabaseConnection } from '../src';

const WHEN = { kind: 'hours' as const, every: 6 };
const AT = '2026-12-17T09:00:00.000Z';

function setup() {
  const db: DatabaseConnection = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  new ExpertRepository(db).ensure('email', true, AT);
  const schedules = new ScheduleRepository(db);
  const checks = new ChecksRepository(db);
  const schedule = (): string =>
    schedules.create({ expert: 'email', task: 'read', input: {}, when: WHEN, nextAt: AT }, AT).id;
  return { db, schedules, checks, schedule };
}

describe('ChecksRepository', () => {
  it('remembers keys and their news items in one transaction', () => {
    const { checks, schedule } = setup();
    const id = schedule();
    checks.record(
      [
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'A',
          line: 'a',
          address: 'https://mail.google.com/mail/u/0/#inbox/a',
          foundAt: AT,
          showFrom: AT,
          key: 'k1',
        },
      ],
      AT,
    );
    expect(checks.seenKeys(id)).toEqual(new Set(['k1']));
    const visible = checks.listVisible(AT, 10);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toMatchObject({
      title: 'A',
      address: 'https://mail.google.com/mail/u/0/#inbox/a',
    });
  });

  it('keeps only what is due and not dismissed, newest first', () => {
    const { checks, schedule } = setup();
    const id = schedule();
    checks.record(
      [
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'older',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#older',
          foundAt: '2026-12-17T09:00:00.000Z',
          showFrom: '2026-12-17T09:00:00.000Z',
          key: 'older',
        },
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'later',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#later',
          foundAt: '2026-12-17T10:00:00.000Z',
          showFrom: '2026-12-18T09:00:00.000Z',
          key: 'later',
        },
      ],
      AT,
    );
    expect(checks.listVisible('2026-12-17T09:30:00.000Z', 10).map((n) => n.title)).toEqual([
      'older',
    ]);
    expect(checks.listVisible('2026-12-18T09:00:00.000Z', 10).map((n) => n.title)).toEqual([
      'later',
      'older',
    ]);
  });

  it('dismisses one or the given ids, and leaves dismissed items out', () => {
    const { checks, schedule } = setup();
    const id = schedule();
    checks.record(
      [
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'one',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#one',
          foundAt: AT,
          showFrom: AT,
          key: 'one',
        },
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'two',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#two',
          foundAt: AT,
          showFrom: AT,
          key: 'two',
        },
      ],
      AT,
    );
    const [first] = checks.listVisible(AT, 10);
    expect(first).toBeDefined();
    expect(checks.dismiss(first?.id ?? '', AT)).toBe(true);
    expect(checks.dismiss(first?.id ?? '', AT)).toBe(false);
    checks.dismissMany(
      checks.listVisible(AT, 10).map((n) => n.id),
      AT,
    );
    expect(checks.listVisible(AT, 10)).toEqual([]);
  });

  it('dismisses only the ids it is given', () => {
    const { checks, schedule } = setup();
    const id = schedule();
    checks.record(
      [
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'one',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#one',
          foundAt: AT,
          showFrom: AT,
          key: 'one',
        },
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'two',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#two',
          foundAt: AT,
          showFrom: AT,
          key: 'two',
        },
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'three',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#three',
          foundAt: AT,
          showFrom: AT,
          key: 'three',
        },
      ],
      AT,
    );
    const visible = checks.listVisible(AT, 10);
    expect(visible.map((n) => n.title).sort()).toEqual(['one', 'three', 'two']);
    const kept = visible[2];
    expect(kept).toBeDefined();
    checks.dismissMany(
      visible.slice(0, 2).map((n) => n.id),
      AT,
    );
    expect(checks.listVisible(AT, 10).map((n) => n.id)).toEqual([kept?.id ?? '']);
  });

  it('deleting the schedule deletes its memory', () => {
    const { checks, schedules, schedule } = setup();
    const id = schedule();
    checks.record(
      [
        {
          scheduleId: id,
          expertId: 'email',
          taskId: 'read',
          title: 'gone',
          line: '',
          address: 'https://mail.google.com/mail/u/0/#gone',
          foundAt: AT,
          showFrom: AT,
          key: 'gone',
        },
      ],
      AT,
    );
    expect(checks.seenKeys(id).size).toBe(1);
    schedules.remove(id);
    expect(checks.seenKeys(id)).toEqual(new Set());
    expect(checks.listVisible(AT, 10)).toEqual([]);
  });
});
