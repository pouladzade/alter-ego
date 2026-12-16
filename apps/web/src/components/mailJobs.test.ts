import { describe, expect, it } from 'vitest';
import type { AgentTask } from '@alter-ego/shared';
import { tasksToRecords } from './mailJobs';

function task(overrides: Partial<AgentTask>): AgentTask {
  return {
    id: 'task-1',
    kind: 'gmail_read',
    status: 'succeeded',
    payload: { query: 'from:hosting-support' },
    result: null,
    error: null,
    createdAt: '2026-12-16T09:00:00.000Z',
    startedAt: '2026-12-16T09:00:01.000Z',
    finishedAt: '2026-12-16T09:01:00.000Z',
    ...overrides,
  };
}

describe('tasksToRecords', () => {
  it('returns empty records for an empty task list', () => {
    expect(tasksToRecords([])).toEqual({ mails: [], jobs: [] });
  });

  it('maps finished gmail_read results into mail records', () => {
    const records = tasksToRecords([
      task({
        id: 'mail-1',
        kind: 'gmail_read',
        result: {
          mails: [
            {
              subject: 'Application reply',
              from: 'recruiter@example.com',
              date: '2026-12-15',
              summary: 'They asked for your notice period.',
              link: 'https://mail.example.com/1',
            },
            {
              subject: 'Hosting renewal',
              contact: 'billing@host.example',
              date: '2026-12-14',
              preview: 'Renewal due next week.',
            },
          ],
        },
      }),
    ]);
    expect(records.mails).toEqual([
      {
        id: 'mail-1:0',
        taskId: 'mail-1',
        subject: 'Application reply',
        contact: 'recruiter@example.com',
        date: '2026-12-15',
        preview: 'They asked for your notice period.',
        link: 'https://mail.example.com/1',
      },
      {
        id: 'mail-1:1',
        taskId: 'mail-1',
        subject: 'Hosting renewal',
        contact: 'billing@host.example',
        date: '2026-12-14',
        preview: 'Renewal due next week.',
        link: '',
      },
    ]);
    expect(records.jobs).toEqual([]);
  });

  it('maps finished linkedin_search results into job records', () => {
    const records = tasksToRecords([
      task({
        id: 'job-1',
        kind: 'linkedin_search',
        result: {
          jobs_with_links: [
            {
              title: 'Software Engineer',
              company: 'Example GmbH',
              location: 'Berlin',
              easyApply: true,
              link: 'https://www.linkedin.com/jobs/view/1',
            },
            {
              role: 'Frontend Engineer',
              company: 'Acme',
              location: 'Remote',
              easyApply: false,
            },
          ],
        },
      }),
    ]);
    expect(records.jobs).toEqual([
      {
        id: 'job-1:0',
        taskId: 'job-1',
        role: 'Software Engineer',
        company: 'Example GmbH',
        location: 'Berlin',
        outcome: 'Easy Apply',
        link: 'https://www.linkedin.com/jobs/view/1',
      },
      {
        id: 'job-1:1',
        taskId: 'job-1',
        role: 'Frontend Engineer',
        company: 'Acme',
        location: 'Remote',
        outcome: 'Not Easy Apply',
        link: '',
      },
    ]);
    expect(records.mails).toEqual([]);
  });

  it('ignores non-succeeded tasks and unrelated kinds', () => {
    const records = tasksToRecords([
      task({ id: 'a', status: 'failed', result: { mails: [{ subject: 'x' }] } }),
      task({ id: 'b', kind: 'gmail_send', result: { mails: [{ subject: 'x' }] } }),
      task({
        id: 'c',
        status: 'queued',
        kind: 'gmail_read',
        result: { mails: [{ subject: 'x' }] },
      }),
    ]);
    expect(records).toEqual({ mails: [], jobs: [] });
  });

  it('degrades malformed or empty card fields to empty strings', () => {
    const records = tasksToRecords([
      task({
        id: 'mail-2',
        kind: 'gmail_read',
        result: { mails: [{ from: 42, subject: null, date: { yep: true } }] },
      }),
      task({
        id: 'job-2',
        kind: 'linkedin_search',
        result: { jobs: [{ title: 'Dev', company: 5, location: null, easyApply: 'maybe' }] },
      }),
    ]);
    expect(records.mails[0]).toEqual({
      id: 'mail-2:0',
      taskId: 'mail-2',
      subject: '',
      contact: '42',
      date: '{"yep":true}',
      preview: '',
      link: '',
    });
    expect(records.jobs[0]?.outcome).toBe('');
  });
});
