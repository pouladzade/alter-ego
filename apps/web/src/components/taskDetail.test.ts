import { describe, it, expect } from 'vitest';
import type { AgentEvent, AgentTask } from '@alter-ego/shared';
import {
  assumedAnswers,
  eventCost,
  firstErrorLine,
  formatDuration,
  resultCards,
  resultRows,
  resultSummary,
  taskRerunInput,
  taskSubtitle,
  taskTitle,
} from './taskDetail';

/**
 * Pure helpers for the task detail panel. Results and payloads are untrusted
 * JSON, so the malformed cases must degrade to empty values, never throw.
 */

const T0 = '2026-12-15T09:00:00.000Z';
const T1 = '2026-12-15T09:02:41.000Z';

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 'task-1',
    kind: 'gmail_read',
    status: 'queued',
    payload: { query: 'from:hosting-support', maxResults: 10 },
    result: null,
    error: null,
    createdAt: T0,
    startedAt: null,
    finishedAt: null,
    ...overrides,
  };
}

function event(overrides: Partial<AgentEvent>): AgentEvent {
  return {
    id: 1,
    taskId: 'task-1',
    at: T0,
    type: 'assistant',
    text: 'hello',
    data: null,
    ...overrides,
  };
}

describe('formatDuration', () => {
  it('formats a normal span like 2m 41s', () => {
    expect(formatDuration(T0, T1)).toBe('2m 41s');
  });

  it('formats seconds, minutes, hours and zero', () => {
    expect(formatDuration(T0, '2026-12-15T09:00:41.000Z')).toBe('41s');
    expect(formatDuration(T0, '2026-12-15T09:59:59.000Z')).toBe('59m 59s');
    expect(formatDuration(T0, '2026-12-15T10:02:03.000Z')).toBe('1h 2m 3s');
    expect(formatDuration(T0, T0)).toBe('0s');
  });

  it('returns an empty string for missing or malformed dates', () => {
    expect(formatDuration(null, T1)).toBe('');
    expect(formatDuration(T0, null)).toBe('');
    expect(formatDuration('not-a-date', T1)).toBe('');
    expect(formatDuration(T0, 'not-a-date')).toBe('');
  });

  it('clamps a negative span to 0s', () => {
    expect(formatDuration(T1, T0)).toBe('0s');
  });
});

describe('taskTitle', () => {
  it('apply: title and company, title only, then link host fallback', () => {
    const base = {
      kind: 'linkedin_apply',
      payload: { jobUrl: 'https://www.linkedin.com/jobs/view/42/' },
    } as const;
    expect(
      taskTitle(
        task({ ...base, payload: { ...base.payload, title: 'Engineer', company: 'Acme' } }),
      ),
    ).toBe('Engineer · Acme');
    expect(taskTitle(task({ ...base, payload: { ...base.payload, title: 'Engineer' } }))).toBe(
      'Engineer',
    );
    expect(taskTitle(task(base))).toBe('www.linkedin.com');
  });

  it('apply: malformed link falls back to the raw text', () => {
    const t = task({
      kind: 'linkedin_apply',
      payload: { jobUrl: 'not a url' },
    });
    expect(taskTitle(t)).toBe('not a url');
  });

  it('apply: empty payload yields an empty title', () => {
    expect(taskTitle(task({ kind: 'linkedin_apply', payload: {} }))).toBe('');
  });

  it('send: recipient and subject', () => {
    expect(
      taskTitle(
        task({
          kind: 'gmail_send',
          payload: { to: 'a@example.com', subject: 'Hello', body: 'Hi' },
        }),
      ),
    ).toBe('a@example.com — Hello');
  });

  it('send: missing subject still shows the recipient', () => {
    expect(taskTitle(task({ kind: 'gmail_send', payload: { to: 'a@example.com' } }))).toBe(
      'a@example.com',
    );
  });

  it('search: keywords with and without location', () => {
    expect(
      taskTitle(
        task({
          kind: 'linkedin_search',
          payload: { keywords: 'react', location: 'Berlin', easyApplyOnly: true },
        }),
      ),
    ).toBe('react — Berlin');
    expect(taskTitle(task({ kind: 'linkedin_search', payload: { keywords: 'react' } }))).toBe(
      'react',
    );
  });

  it('read: the query', () => {
    expect(
      taskTitle(
        task({ kind: 'gmail_read', payload: { query: 'from:hosting-support newer_than:7d' } }),
      ),
    ).toBe('from:hosting-support newer_than:7d');
  });
});

describe('firstErrorLine', () => {
  it('returns the first non-empty line', () => {
    expect(firstErrorLine('\n  Something went wrong\nMore details')).toBe('Something went wrong');
  });

  it('returns an empty string for null or blank errors', () => {
    expect(firstErrorLine(null)).toBe('');
    expect(firstErrorLine('')).toBe('');
    expect(firstErrorLine('\n  \n')).toBe('');
  });
});

describe('taskSubtitle', () => {
  it('queued and running are plain statuses', () => {
    expect(taskSubtitle(task({ status: 'queued' }))).toBe('queued');
    expect(taskSubtitle(task({ status: 'running', startedAt: T0 }))).toBe('running');
  });

  it('finished tasks show the outcome and duration', () => {
    expect(taskSubtitle(task({ status: 'succeeded', startedAt: T0, finishedAt: T1 }))).toBe(
      'succeeded · 2m 41s',
    );
    expect(taskSubtitle(task({ status: 'cancelled', startedAt: T0, finishedAt: T1 }))).toBe(
      'cancelled · 2m 41s',
    );
  });

  it('failed tasks append the first error line', () => {
    const t = task({
      status: 'failed',
      startedAt: T0,
      finishedAt: T1,
      error: 'CAPTCHA shown\nstopping',
    });
    expect(taskSubtitle(t)).toBe('failed · 2m 41s · CAPTCHA shown');
  });

  it('missing timestamps degrade to the outcome alone', () => {
    expect(taskSubtitle(task({ status: 'failed', error: 'boom' }))).toBe('failed · boom');
    expect(taskSubtitle(task({ status: 'succeeded' }))).toBe('succeeded');
  });
});

describe('resultSummary', () => {
  it('returns the summary string', () => {
    expect(resultSummary({ summary: 'Applied to 1 job' })).toBe('Applied to 1 job');
  });

  it('returns an empty string when missing, null or non-text', () => {
    expect(resultSummary(null)).toBe('');
    expect(resultSummary({})).toBe('');
    expect(resultSummary({ summary: 5 })).toBe('5');
    expect(resultSummary({ summary: null })).toBe('');
  });
});

describe('assumedAnswers', () => {
  it('collects question/answer pairs', () => {
    expect(
      assumedAnswers({
        assumed: [
          { question: 'Salary', answer: '90000' },
          { question: 'Start date', answer: 'within 3 months' },
        ],
      }),
    ).toEqual([
      { question: 'Salary', answer: '90000' },
      { question: 'Start date', answer: 'within 3 months' },
    ]);
  });

  it('drops non-object items and pairs with both sides empty', () => {
    expect(
      assumedAnswers({
        assumed: ['nope', null, { question: '', answer: '' }, { question: 'Q', answer: 'A' }],
      }),
    ).toEqual([{ question: 'Q', answer: 'A' }]);
  });

  it('returns an empty list for missing or malformed assumed', () => {
    expect(assumedAnswers(null)).toEqual([]);
    expect(assumedAnswers({})).toEqual([]);
    expect(assumedAnswers({ assumed: 'not a list' })).toEqual([]);
    expect(assumedAnswers({ assumed: [1, 2] })).toEqual([]);
  });
});

describe('resultCards', () => {
  it('collects arrays of objects and skips summary and assumed', () => {
    const groups = resultCards({
      summary: 'Found 2',
      assumed: [{ question: 'Q', answer: 'A' }],
      jobs_with_links: [
        { title: 'Dev', company: 'Acme', link: 'https://www.linkedin.com/jobs/1', easy: true },
      ],
      mails: [{ from: 'a@example.com', subject: 'Hi' }],
    });
    expect(groups.map((g) => g.key)).toEqual(['jobs_with_links', 'mails']);
    expect(groups[0]?.items[0]?.['title']).toBe('Dev');
  });

  it('ignores empty arrays, scalar values and arrays without objects', () => {
    expect(resultCards({ empty: [], count: 3, junk: [1, 'two'] })).toEqual([]);
  });

  it('filters non-object items out of a mixed array', () => {
    const groups = resultCards({ mixed: ['bad', { title: 'Keep' }] });
    expect(groups).toEqual([{ key: 'mixed', items: [{ title: 'Keep' }] }]);
  });

  it('returns an empty list for null or empty results', () => {
    expect(resultCards(null)).toEqual([]);
    expect(resultCards({})).toEqual([]);
  });
});

describe('resultRows', () => {
  it('returns remaining scalar keys as label/value rows', () => {
    const rows = resultRows({
      summary: 'Applied',
      assumed: [{ question: 'Q', answer: 'A' }],
      jobs: [{ title: 'Dev' }],
      attempts: 3,
      ok: true,
      note: 'review',
      empty: null,
    });
    expect(rows).toEqual([
      { key: 'attempts', value: '3' },
      { key: 'ok', value: 'true' },
      { key: 'note', value: 'review' },
    ]);
  });

  it('renders nested objects as JSON and drops unrenderable values', () => {
    const rows = resultRows({ extra: { a: 1 }, nil: undefined });
    expect(rows).toEqual([{ key: 'extra', value: '{"a":1}' }]);
  });

  it('returns an empty list for null results', () => {
    expect(resultRows(null)).toEqual([]);
  });
});

describe('eventCost', () => {
  it('sums numeric costUsd values', () => {
    const events = [
      event({ data: { costUsd: 0.04 } }),
      event({ data: { costUsd: 0.08 } }),
      event({ data: { tokens: 10 } }),
    ];
    expect(eventCost(events)).toBeCloseTo(0.12);
  });

  it('ignores missing, null and non-numeric cost values', () => {
    expect(
      eventCost([
        event({}),
        event({ data: null }),
        event({ data: { costUsd: '0.5' } }),
        event({ data: { costUsd: Number.NaN } }),
      ]),
    ).toBe(0);
  });

  it('returns zero for an empty list', () => {
    expect(eventCost([])).toBe(0);
  });
});

describe('taskRerunInput', () => {
  it('rebuilds a valid payload for each kind', () => {
    expect(
      taskRerunInput(
        task({
          kind: 'linkedin_search',
          payload: { keywords: 'react', location: 'Berlin', easyApplyOnly: true },
        }),
      ),
    ).toEqual({
      kind: 'linkedin_search',
      payload: { keywords: 'react', location: 'Berlin', easyApplyOnly: true },
    });
    expect(
      taskRerunInput(
        task({
          kind: 'linkedin_apply',
          payload: {
            jobUrl: 'https://www.linkedin.com/jobs/view/42/',
            answers: { 'work permit': 'Example Work Permit' },
          },
        }),
      ),
    ).toEqual({
      kind: 'linkedin_apply',
      payload: {
        jobUrl: 'https://www.linkedin.com/jobs/view/42/',
        answers: { 'work permit': 'Example Work Permit' },
      },
    });
    expect(
      taskRerunInput(
        task({ kind: 'gmail_send', payload: { to: 'a@example.com', subject: 'Hi', body: 'Yo' } }),
      ),
    ).toEqual({ kind: 'gmail_send', payload: { to: 'a@example.com', subject: 'Hi', body: 'Yo' } });
    expect(
      taskRerunInput(task({ kind: 'gmail_read', payload: { query: 'from:x', maxResults: 10 } })),
    ).toEqual({
      kind: 'gmail_read',
      payload: { query: 'from:x', maxResults: 10 },
    });
  });

  it('returns null for malformed payloads', () => {
    expect(taskRerunInput(task({ kind: 'gmail_read', payload: { query: '' } }))).toBeNull();
    expect(
      taskRerunInput(task({ kind: 'gmail_send', payload: { to: 'not-an-email' } })),
    ).toBeNull();
    expect(
      taskRerunInput(
        task({ kind: 'linkedin_apply', payload: { jobUrl: 'https://example.com/x' } }),
      ),
    ).toBeNull();
    expect(taskRerunInput(task({ kind: 'linkedin_search', payload: {} }))).toBeNull();
  });
});
