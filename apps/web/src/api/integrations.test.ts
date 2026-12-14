import { describe, it, expect, vi, afterEach } from 'vitest';
import { listApprovals, listActions } from './authority';
import { listDrafts, submitDraft, decideApproval } from './domains';
import {
  abandonJobSource,
  authorizeSend,
  confirmJobSource,
  createJobSource,
  dispatchMail,
  draftReply,
  fetchSecretKeyStatus,
  generateJobDraft,
  handOffJobSource,
  importMessage,
  listDispatches,
  lockSecretKey,
  markJobSubmitted,
  prepareJobSource,
  reconcileMail,
  searchMail,
  setupSecretKey,
  unlockSecretKey,
} from './integrations';

/**
 * UI integration: the integrations API client used by the Mail & Jobs view
 * drives the complete Gmail slice — secret-key lifecycle, mailbox search with
 * owner-selected import (no raw id copying), and the
 * draft → approval → authorize → dispatch → reconcile pipeline — with the
 * right request paths, methods, and bodies. Synthetic fixtures only; the
 * fetch stub never touches a live account.
 */
describe('integrations API client (Gmail completion slice)', () => {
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

  it('drives the secret-key lifecycle: status, setup, lock, unlock', async () => {
    stubFetch({ configured: false, unlocked: false });
    await fetchSecretKeyStatus();
    expect(calls[0]?.path).toBe('/api/integrations/secret-key/status');
    expect(calls[0]?.method).toBe('GET');

    stubFetch({ configured: true, unlocked: true });
    await setupSecretKey('synthetic-passphrase');
    expect(calls[1]?.path).toBe('/api/integrations/secret-key/setup');
    expect(calls[1]?.body).toEqual({ passphrase: 'synthetic-passphrase' });

    stubFetch({ configured: true, unlocked: false });
    await lockSecretKey();
    expect(calls[2]?.path).toBe('/api/integrations/secret-key/lock');
    expect(calls[2]?.body).toEqual({});

    stubFetch({ configured: true, unlocked: true });
    await unlockSecretKey('synthetic-passphrase');
    expect(calls[3]?.path).toBe('/api/integrations/secret-key/unlock');
    expect(calls[3]?.body).toEqual({ passphrase: 'synthetic-passphrase' });
  });

  it('searches the mailbox by query and imports the selected hit without raw ids', async () => {
    const hit = {
      id: 'msg-1',
      threadId: 'thread-1',
      subject: 'Interview',
      from: 'recruiter@example.test',
      date: '2026-12-13T00:00:00Z',
    };

    stubFetch([hit]);
    const results = await searchMail('from:recruiter@example.test');
    expect(results).toEqual([hit]);
    expect(calls[0]?.path).toBe('/api/integrations/gmail/search?q=from%3Arecruiter%40example.test');
    expect(calls[0]?.method).toBe('GET');

    // The owner selects a search result; the ids flow from the hit, never from
    // manual copying.
    const imported = {
      id: 'imp-1',
      connectionId: 'conn-1',
      gmailMessageId: hit.id,
      gmailThreadId: hit.threadId,
      rfc822MessageId: '<msg-1@mail.example>',
      subject: hit.subject,
      fromAddress: hit.from,
      toAddress: null,
      date: hit.date,
      body: 'Hello candidate.',
      bodySha256: 'a'.repeat(64),
      source: 'message',
      provenance: `gmail:${hit.id}:${hit.threadId}`,
      grantId: 'grant-1',
      importedAt: '',
    };
    stubFetch(imported);
    await importMessage({ gmailMessageId: hit.id, gmailThreadId: hit.threadId });
    expect(calls[1]?.path).toBe('/api/integrations/gmail/import');
    expect(calls[1]?.body).toEqual({ gmailMessageId: 'msg-1', gmailThreadId: 'thread-1' });
  });

  it('drives the full pipeline: draft → submit → approve → authorize → dispatch → reconcile', async () => {
    const draft = {
      id: 'd1',
      caseId: 'c1',
      domain: 'email',
      schemaVersion: 1,
      kind: 'email_reply',
      subject: 'Re: Interview',
      body: 'Thanks for reaching out.',
      recipient: 'recruiter@example.test',
      target: 'conn-1',
      revision: 1,
      status: 'editing',
      stale: false,
      actionId: null,
      approvalId: null,
      createdAt: '',
      updatedAt: '',
    };

    // Compose: reply to an imported message (the reply is a versioned draft).
    stubFetch(draft);
    await draftReply('imp-1', 'Thanks for reaching out.');
    expect(calls[0]?.path).toBe('/api/integrations/gmail/draft');
    expect(calls[0]?.body).toEqual({ importId: 'imp-1', body: 'Thanks for reaching out.' });

    // Submit for approval (exact-payload snapshot created server-side).
    stubFetch({ ...draft, status: 'awaiting_approval', actionId: 'a1', approvalId: 'ap1' });
    await submitDraft('d1');
    expect(calls[1]?.path).toBe('/api/domains/drafts/d1/submit');

    // The approvals list feeds the exact-payload review; approve only the
    // pinned snapshot.
    stubFetch([
      { id: 'ap1', decision: 'pending', snapshot: { recipient: 'recruiter@example.test' } },
    ]);
    await listApprovals();
    expect(calls[2]?.path).toBe('/api/authority/approvals');

    stubFetch({ id: 'ap1', decision: 'approved' });
    await decideApproval('ap1', 'approved');
    expect(calls[3]?.path).toBe('/api/domains/approvals/ap1/decide');
    expect(calls[3]?.body).toEqual({ decision: 'approved' });

    // The pipeline lists drafts/actions/dispatches to render per-action steps.
    stubFetch([{ ...draft, status: 'approved', actionId: 'a1', approvalId: 'ap1' }]);
    await listDrafts();
    stubFetch([{ id: 'a1', draftId: 'd1', state: 'Approved', version: '1' }]);
    await listActions();
    stubFetch([]);
    await listDispatches();
    expect(calls[6]?.path).toBe('/api/integrations/gmail/dispatches');

    // Explicit act + disclose authorization for this send.
    stubFetch({ ok: true });
    await authorizeSend('a1');
    expect(calls[7]?.path).toBe('/api/integrations/gmail/actions/a1/authorize');

    // Dispatch the approved, authorized send; nothing dispatches automatically.
    stubFetch({ outcome: 'confirmed_success', dispatch: null });
    await dispatchMail('a1');
    expect(calls[8]?.path).toBe('/api/integrations/gmail/actions/a1/dispatch');
    expect(calls[8]?.body).toEqual({ actionId: 'a1' });

    // An unknown outcome is reconciled, never auto-retried.
    stubFetch({
      outcome: 'still_unknown',
      evidence: 'no sent message found via rfc822msgid; outcome remains unknown',
    });
    const reconciled = await reconcileMail('a1');
    expect(calls[9]?.path).toBe('/api/integrations/gmail/actions/a1/reconcile');
    expect(calls[9]?.body).toEqual({});
    expect(reconciled.outcome).toBe('still_unknown');
  });

  it('drives the owner-assisted job flow: register with real posting details → prepare → generate → handoff → submitted → confirm', async () => {
    const source = {
      id: 'j1',
      kind: 'linkedin_link',
      ref: 'https://www.linkedin.com/jobs/view/1',
      jobUrl: null,
      title: null,
      role: 'backend engineer',
      company: 'Acme Corp',
      location: 'Remote',
      postingText: 'We seek a backend engineer.',
      caseId: null,
      status: 'pending_review',
      preparedAt: null,
      handedOffAt: null,
      submittedAt: null,
      confirmedAt: null,
      abandonedAt: null,
      createdAt: '',
      updatedAt: '',
    };

    // Registration carries the owner-provided posting text, company, location.
    stubFetch(source);
    await createJobSource({
      kind: 'linkedin_link',
      ref: 'https://www.linkedin.com/jobs/view/1',
      role: 'backend engineer',
      company: 'Acme Corp',
      location: 'Remote',
      postingText: 'We seek a backend engineer.',
    });
    expect(calls[0]?.path).toBe('/api/integrations/jobs');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toEqual({
      kind: 'linkedin_link',
      ref: 'https://www.linkedin.com/jobs/view/1',
      role: 'backend engineer',
      company: 'Acme Corp',
      location: 'Remote',
      postingText: 'We seek a backend engineer.',
    });

    // Prepare opens the case (no placeholder draft is produced).
    stubFetch({ ...source, status: 'prepared', caseId: 'c1', preparedAt: 't1' });
    await prepareJobSource('j1');
    expect(calls[1]?.path).toBe('/api/integrations/jobs/j1/prepare');

    // Provider-assisted generation with selected claim ids only.
    stubFetch({ run: { state: 'completed' }, draft: null });
    await generateJobDraft('j1', ['claim-1']);
    expect(calls[2]?.path).toBe('/api/integrations/jobs/j1/draft');
    expect(calls[2]?.body).toEqual({ claimIds: ['claim-1'] });

    // Handoff, owner-reported submission, and confirmation are separate steps.
    stubFetch({ ...source, status: 'handed_off', handedOffAt: 't2' });
    await handOffJobSource('j1');
    expect(calls[3]?.path).toBe('/api/integrations/jobs/j1/handoff');

    stubFetch({ ...source, status: 'submitted_by_owner', submittedAt: 't3' });
    await markJobSubmitted('j1');
    expect(calls[4]?.path).toBe('/api/integrations/jobs/j1/submitted');

    stubFetch({ ...source, status: 'confirmed', confirmedAt: 't4' });
    await confirmJobSource('j1');
    expect(calls[5]?.path).toBe('/api/integrations/jobs/j1/confirm');

    // Abandon is its own endpoint (valid only before submission).
    stubFetch({ ...source, status: 'abandoned', abandonedAt: 't5' });
    await abandonJobSource('j1');
    expect(calls[6]?.path).toBe('/api/integrations/jobs/j1/abandon');
  });

  it('sends the owner-pasted job URL when registering an alert-sourced job', async () => {
    stubFetch({
      id: 'j2',
      kind: 'linkedin_alert',
      ref: 'import-1',
      jobUrl: 'https://www.linkedin.com/jobs/view/9',
      title: null,
      role: 'engineer',
      company: 'X',
      location: 'Y',
      postingText: 'z',
      caseId: null,
      status: 'pending_review',
      preparedAt: null,
      handedOffAt: null,
      submittedAt: null,
      confirmedAt: null,
      abandonedAt: null,
      createdAt: '',
      updatedAt: '',
    });
    await createJobSource({
      kind: 'linkedin_alert',
      ref: 'import-1',
      jobUrl: 'https://www.linkedin.com/jobs/view/9',
      role: 'engineer',
      company: 'X',
      location: 'Y',
      postingText: 'z',
    });
    expect(calls[0]?.path).toBe('/api/integrations/jobs');
    expect(calls[0]?.body).toEqual({
      kind: 'linkedin_alert',
      ref: 'import-1',
      jobUrl: 'https://www.linkedin.com/jobs/view/9',
      role: 'engineer',
      company: 'X',
      location: 'Y',
      postingText: 'z',
    });
  });
});
