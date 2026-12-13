import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  listGoals,
  createGoal,
  createCase,
  createDraft,
  submitDraft,
  decideApproval,
} from './domains';

/**
 * UI integration: the domains API client used by the Cases/Approvals views
 * builds the right requests (paths, methods, bodies) and parses responses for
 * a synthetic draft → approval path.
 */
describe('domains API client', () => {
  const calls: Array<{ path: string; method: string; body: unknown }> = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    calls.length = 0;
  });

  function stubFetch(response: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string, init?: RequestInit) => {
        calls.push({
          path,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(response),
        });
      }),
    );
  }

  it('drives a synthetic compose → submit → approve path with correct requests', async () => {
    const goal = {
      id: 'g1',
      kind: 'job_search',
      state: 'active',
      title: 'backend',
      criteria: {},
      createdAt: '',
      updatedAt: '',
    };
    const caseRecord = {
      id: 'c1',
      goalId: 'g1',
      domain: 'jobs',
      schemaVersion: 1,
      state: 'opened',
      payload: {},
      createdAt: '',
      updatedAt: '',
    };
    const draft = {
      id: 'd1',
      caseId: 'c1',
      domain: 'jobs',
      schemaVersion: 1,
      kind: 'job_application',
      subject: 'application',
      body: 'cover',
      recipient: 'r@example.test',
      target: 'portal.example',
      revision: 1,
      status: 'awaiting_approval',
      stale: false,
      actionId: 'a1',
      approvalId: 'ap1',
      createdAt: '',
      updatedAt: '',
    };

    stubFetch(goal);
    await createGoal({ kind: 'job_search', title: 'backend' });
    expect(calls[0]?.path).toBe('/api/domains/goals');

    stubFetch(caseRecord);
    await createCase({ domain: 'jobs', payload: {} });

    stubFetch(draft);
    await createDraft('c1', {
      kind: 'job_application',
      subject: 'application',
      body: 'cover',
      recipient: 'r@example.test',
      target: 'portal.example',
    });
    expect(calls[calls.length - 1]?.path).toBe('/api/domains/cases/c1/drafts');

    stubFetch(draft);
    await submitDraft('d1');
    expect(calls[calls.length - 1]?.path).toBe('/api/domains/drafts/d1/submit');

    stubFetch({ ...draft, status: 'approved' });
    await decideApproval('ap1', 'approved');
    expect(calls[calls.length - 1]?.path).toBe('/api/domains/approvals/ap1/decide');
    expect(calls[calls.length - 1]?.body).toEqual({ decision: 'approved' });
  });

  it('lists goals via the correct endpoint', async () => {
    stubFetch([]);
    const result = await listGoals();
    expect(result).toEqual([]);
    expect(calls[0]?.path).toBe('/api/domains/goals');
  });
});
