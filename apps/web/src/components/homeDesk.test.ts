import { describe, expect, it } from 'vitest';
import type { AgentTask, Approval, CheckState } from '@alter-ego/shared';
import { checkWords, doneToday, needItems, newsLink } from './homeDesk';

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 't1',
    kind: 'linkedin_apply',
    status: 'queued',
    payload: { title: 'Data Analyst', company: 'Example GmbH' },
    result: null,
    error: null,
    createdAt: '2026-12-17T10:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    ...overrides,
  };
}

function approval(overrides: Partial<Approval>): Approval {
  return {
    id: 'a1',
    caseId: null,
    actionId: null,
    runId: null,
    decision: 'pending',
    validUntil: null,
    decidedAt: null,
    decidedReason: null,
    revokedAt: null,
    revokedReason: null,
    createdAt: '2026-12-17T10:00:00.000Z',
    snapshot: {
      id: 's1',
      approvalId: 'a1',
      payloadHash: 'h',
      recipient: 'recruiter@example.com',
      target: 'gmail',
      version: '1',
      fingerprint: 'f',
      createdAt: '2026-12-17T10:00:00.000Z',
    },
    ...overrides,
  };
}

describe('needItems', () => {
  it('lists unclear results first, then held tasks, then pending approvals', () => {
    const items = needItems(
      [
        task({ id: 'held', held: { kind: 'ask', sentence: 'Email asks before writing first.' } }),
        task({ id: 'unclear', status: 'failed', effectState: 'unknown' }),
        task({ id: 'plain' }),
      ],
      [approval({}), approval({ id: 'done', decision: 'approved' })],
    );
    expect(items.map((i) => i.key)).toEqual(['unclear-unclear', 'ask-held', 'approval-a1']);
    expect(items[1]?.detail).toBe('Email asks before writing first.');
    expect(items[0]?.title).toBe('LinkedIn application: Data Analyst · Example GmbH');
  });

  it('is empty when nothing is known yet', () => {
    expect(needItems(null, null)).toEqual([]);
  });

  it('leaves out held tasks the owner already allowed and revoked approvals', () => {
    const items = needItems(
      [task({ held: { kind: 'ask', sentence: 'Asks.' }, approvedAt: '2026-12-17T10:05:00.000Z' })],
      [approval({ revokedAt: '2026-12-17T10:06:00.000Z' })],
    );
    expect(items).toEqual([]);
  });
});

describe('doneToday', () => {
  const now = Date.parse('2026-12-17T15:00:00');

  it('keeps the tasks that ended today, newest first, without cancelled ones', () => {
    const items = doneToday(
      [
        task({ id: 'old', status: 'succeeded', finishedAt: '2026-12-16T12:00:00' }),
        task({ id: 'early', status: 'succeeded', finishedAt: '2026-12-17T09:00:00' }),
        task({ id: 'late', status: 'succeeded', finishedAt: '2026-12-17T14:00:00' }),
        task({ id: 'gone', status: 'cancelled', finishedAt: '2026-12-17T14:30:00' }),
      ],
      now,
    );
    expect(items.map((i) => i.key)).toEqual(['late', 'early']);
  });

  it('says why a failed task stopped', () => {
    const [item] = doneToday(
      [
        task({
          status: 'failed',
          finishedAt: '2026-12-17T13:00:00',
          error: 'The site wants an account first.\nstack',
        }),
      ],
      now,
    );
    expect(item?.failed).toBe(true);
    expect(item?.text).toBe(
      'LinkedIn application: Data Analyst · Example GmbH. Stopped: The site wants an account first.',
    );
  });

  it('shows at most the given number', () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      task({ id: `t${i}`, status: 'succeeded', finishedAt: `2026-12-17T1${i % 5}:00:00` }),
    );
    expect(doneToday(many, now, 4)).toHaveLength(4);
  });
});

describe('checkWords', () => {
  const check = (over: Partial<CheckState>): CheckState => ({
    scheduleId: 's1',
    expertId: 'email',
    expertName: 'Email',
    taskId: 'read',
    taskTitle: 'Read email',
    lastRunAt: null,
    lastFailed: false,
    missed: false,
    ...over,
  });
  const now = Date.parse('2026-12-18T09:30:00');

  it('says when it looked, failed, missed or never looked', () => {
    expect(checkWords(check({}), now)).toBe('Email, read email: has not looked yet');
    expect(checkWords(check({ lastRunAt: '2026-12-18T07:00:00' }), now)).toBe(
      'Email, read email: looked at 07:00',
    );
    expect(checkWords(check({ lastRunAt: '2026-12-18T07:00:00', lastFailed: true }), now)).toBe(
      'Email, read email: failed at 07:00',
    );
    expect(checkWords(check({ missed: true }), now)).toBe(
      'Email, read email: missed, the computer was off',
    );
  });
});

describe('newsLink', () => {
  it('opens only web addresses', () => {
    expect(newsLink('https://mail.google.com/mail/u/0/#inbox/abc')).toBe(
      'https://mail.google.com/mail/u/0/#inbox/abc',
    );
    expect(newsLink('javascript:alert(1)')).toBeNull();
    expect(newsLink('http://mail.google.com/')).toBeNull();
  });
});
