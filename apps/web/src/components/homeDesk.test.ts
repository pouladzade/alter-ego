import { describe, expect, it } from 'vitest';
import type { AgentTask, Approval } from '@alter-ego/shared';
import { doneToday, needItems } from './homeDesk';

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
