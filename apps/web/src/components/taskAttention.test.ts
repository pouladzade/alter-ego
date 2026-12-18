import { describe, expect, it } from 'vitest';
import type { AgentTask, TaskAbout } from '@alter-ego/shared';
import {
  allowedNote,
  answerLabels,
  askingTasks,
  attentionOf,
  payloadLines,
  questionTasks,
  secondsLeft,
} from './taskAttention';

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 't1',
    kind: 'gmail_send',
    status: 'queued',
    payload: {},
    result: null,
    error: null,
    createdAt: '2026-12-17T10:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    ...overrides,
  };
}

describe('attentionOf', () => {
  it('names what a task waits for', () => {
    expect(attentionOf(task({}))).toBeNull();
    expect(attentionOf(task({ held: { kind: 'ask', sentence: 'Asks.' } }))).toEqual({
      kind: 'ask',
      sentence: 'Asks.',
    });
    expect(attentionOf(task({ held: { kind: 'limit', sentence: 'Used up.' } }))?.kind).toBe(
      'limit',
    );
    expect(attentionOf(task({ held: { kind: 'blocked', sentence: 'Never.' } }))?.kind).toBe(
      'blocked',
    );
    expect(attentionOf(task({ status: 'failed', effectState: 'unknown' }))).toEqual({
      kind: 'unclear',
    });
    expect(attentionOf(task({ status: 'succeeded', effectState: 'confirmed' }))).toBeNull();
  });

  it('shows "You allowed this" for a queued task after the OK', () => {
    const allowed = task({
      held: { kind: 'ask', sentence: 'Asks.' },
      approvedAt: '2026-12-17T10:05:00.000Z',
    });
    expect(attentionOf(allowed)).toEqual({ kind: 'allowed' });
    expect(askingTasks([allowed, task({ held: { kind: 'ask', sentence: 'Asks.' } })])).toHaveLength(
      1,
    );
    expect(askingTasks(null)).toEqual([]);
  });
});

describe('a block after the OK', () => {
  it('is shown instead of "You allowed this"', () => {
    const held = { kind: 'blocked' as const, sentence: 'Sends messages: blocked.' };
    expect(attentionOf(task({ approvedAt: '2026-12-17T10:05:00.000Z', held }))).toEqual(held);
  });
});

describe('payloadLines', () => {
  it('shows an email in full as plain text', () => {
    const lines = payloadLines(
      task({
        payload: { body: '<b>Hello</b>\nSecond line', to: 'ada@example.com', subject: 'Hi' },
      }),
    );
    expect(lines.map((l) => l.label)).toEqual(['To', 'Subject', 'Message']);
    expect(lines[2]?.value).toBe('<b>Hello</b>\nSecond line');
  });

  it('shows an application with its answers', () => {
    const lines = payloadLines(
      task({
        kind: 'linkedin_apply',
        payload: {
          jobUrl: 'https://www.linkedin.com/jobs/view/1',
          title: 'Engineer',
          company: 'Example GmbH',
          answers: { notice: '3 months' },
        },
      }),
    );
    expect(lines.map((l) => l.label)).toEqual(['Job link', 'Job title', 'Company', 'Answers']);
    expect(lines[3]?.value).toBe('notice: 3 months');
  });
});

describe('allowedNote', () => {
  it('says when the agent is idle', () => {
    expect(allowedNote(false)).toBe('Allowed. It goes out when you start the agent.');
    expect(allowedNote(true)).toBe('Allowed.');
  });
});

describe('answerLabels', () => {
  const about = (expert: string, title: string): TaskAbout => ({
    expert,
    expertName: expert,
    icon: 'mail' as never,
    title,
    input: [],
  });

  it('names the answer by what the click does', () => {
    expect(answerLabels(task({ kind: 'gmail_send' }))).toEqual({
      yes: 'Send it',
      no: "Don't send",
    });
    expect(
      answerLabels(task({ kind: 'expert_task', about: about('email', 'Send an email') })),
    ).toEqual({
      yes: 'Send it',
      no: "Don't send",
    });
    expect(answerLabels(task({ kind: 'linkedin_apply' }))).toEqual({
      yes: 'Apply',
      no: "Don't apply",
    });
    expect(
      answerLabels(task({ kind: 'expert_task', about: about('network', 'Connect with people') })),
    ).toEqual({ yes: 'Go ahead', no: "Don't do it" });
  });

  it('does not call reading mail a send', () => {
    expect(
      answerLabels(task({ kind: 'expert_task', about: about('email', 'Read new mail') })).yes,
    ).toBe('Go ahead');
  });
});

describe('a question only the owner answers', () => {
  const question = {
    id: 'q1',
    text: 'Are you a human?',
    askedAt: '2026-12-18T10:00:00.000Z',
    until: '2026-12-18T10:00:05.000Z',
  };

  it('shows the question of a running task before anything else', () => {
    const asked = task({ status: 'running', question, effectState: 'unknown' });
    expect(attentionOf(asked)).toEqual({
      kind: 'question',
      text: 'Are you a human?',
      until: question.until,
      typing: false,
    });
    expect(questionTasks([asked, task({})])).toEqual([asked]);
    // A finished task has no question left to answer.
    expect(questionTasks([task({ status: 'succeeded', question })])).toEqual([]);
  });

  it('counts the seconds left, never below zero', () => {
    const at = Date.parse(question.askedAt);
    expect(secondsLeft(question.until, at)).toBe(5);
    expect(secondsLeft(question.until, at + 4100)).toBe(1);
    expect(secondsLeft(question.until, at + 9000)).toBe(0);
    expect(secondsLeft('not a time', at)).toBe(0);
  });
});
