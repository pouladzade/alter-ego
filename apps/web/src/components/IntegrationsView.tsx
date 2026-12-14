import { useCallback, useEffect, useState } from 'react';
import type {
  Action,
  Approval,
  Case,
  Claim,
  Draft,
  JobSource,
  MailConnectionStatusView,
  MailDispatch,
  MailImport,
  MailSearchHit,
  ProviderStatus,
  SecretKeyStatus,
} from '@alter-ego/shared';
import { listActions, listApprovals } from '../api/authority';
import {
  createDraft,
  decideApproval,
  listCases,
  listDrafts,
  reviseDraft,
  submitDraft,
} from '../api/domains';
import { listCurrent } from '../api/knowledge';
import { fetchProviderStatus } from '../api/provider';
import {
  abandonJobSource,
  authorizeSend,
  configureMail,
  confirmJobSource,
  createJobSource,
  dispatchMail,
  draftReply,
  fetchMailStatus,
  fetchSecretKeyStatus,
  generateJobDraft,
  handOffJobSource,
  importMessage,
  listDispatches,
  listImports,
  listJobSources,
  lockSecretKey,
  markJobSubmitted,
  prepareJobSource,
  reconcileMail,
  revokeMail,
  searchMail,
  setupSecretKey,
  unlockSecretKey,
} from '../api/integrations';

/**
 * Gmail connector + LinkedIn-assisted job source. Covers the complete local
 * Gmail slice: at-rest secret-key setup/unlock/lock, connection status,
 * mailbox search with owner-selected import (no raw id copying), reply
 * drafting, exact-payload approval, explicit act/disclose authorization,
 * dispatch, and unknown-outcome reconciliation. Nothing is sent automatically
 * and no live account is ever required for the UI to be exercised.
 *
 * The LinkedIn side is an owner-assisted application flow: the owner registers
 * a source with the real posting text plus company/location, prepares it,
 * generates a tailored draft through the provider under the claim-granular
 * grant gate (or composes a manual draft when the provider is truthfully
 * blocked), reviews/approves the exact payload, and only then hands off —
 * LinkedIn submission itself is always owner-performed.
 */
export function IntegrationsView() {
  const [mail, setMail] = useState<MailConnectionStatusView | null>(null);
  const [key, setKey] = useState<SecretKeyStatus | null>(null);
  const [imports, setImports] = useState<MailImport[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [cases, setCases] = useState<Case[]>([]);
  const [actions, setActions] = useState<Action[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [dispatches, setDispatches] = useState<MailDispatch[]>([]);
  const [jobs, setJobs] = useState<JobSource[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [m, k, im, dr, ca, ac, ap, di, j, cl, ps] = await Promise.all([
        fetchMailStatus(),
        fetchSecretKeyStatus(),
        listImports(),
        listDrafts(),
        listCases(),
        listActions(),
        listApprovals(),
        listDispatches(),
        listJobSources(),
        listCurrent(),
        fetchProviderStatus(),
      ]);
      setMail(m);
      setKey(k);
      setImports(im);
      setDrafts(dr);
      setCases(ca);
      setActions(ac);
      setApprovals(ap);
      setDispatches(di);
      setJobs(j);
      setClaims(cl);
      setProviderStatus(ps);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div>
      {error && <p className="error">{error}</p>}
      <SecretKeyPanel status={key} onChanged={() => void refresh()} />
      <MailPanel status={mail} onChanged={() => void refresh()} />
      <MailboxPanel status={mail} imports={imports} onChanged={() => void refresh()} />
      <ReplyPipelinePanel
        drafts={drafts}
        cases={cases}
        actions={actions}
        approvals={approvals}
        dispatches={dispatches}
        onChanged={() => void refresh()}
      />
      <JobPanel
        jobs={jobs}
        imports={imports}
        drafts={drafts}
        approvals={approvals}
        claims={claims}
        providerStatus={providerStatus}
        onChanged={() => void refresh()}
      />
    </div>
  );
}

/**
 * At-rest secret key lifecycle. The passphrase protects Gmail refresh tokens
 * with AES-256-GCM (scrypt-derived key); only a salt + verifier are stored.
 * The passphrase is never echoed, logged, or placed in a URL, and there is no
 * recovery if it is lost.
 */
function SecretKeyPanel({
  status,
  onChanged,
}: {
  status: SecretKeyStatus | null;
  onChanged: () => void;
}) {
  const [passphrase, setPassphrase] = useState('');

  async function onSetup(e: React.FormEvent) {
    e.preventDefault();
    try {
      await setupSecretKey(passphrase);
      setPassphrase('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onUnlock(e: React.FormEvent) {
    e.preventDefault();
    try {
      await unlockSecretKey(passphrase);
      setPassphrase('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="panel">
      <h3>Secret key (at-rest encryption)</h3>
      <p className="muted">
        Your passphrase seals Gmail refresh tokens at rest (AES-256-GCM, scrypt-derived key). Only a
        random salt and a keyed verifier are stored — never the passphrase or the key itself.
        Locking zeroizes the in-memory key. There is no recovery if the passphrase is lost.
      </p>
      {!status && <p className="muted">Checking secret key status…</p>}

      {status && !status.configured && (
        <form className="claim-form" onSubmit={(e) => void onSetup(e)}>
          <input
            type="password"
            placeholder="choose a passphrase (8+ characters)"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            minLength={8}
            autoComplete="new-password"
            required
          />
          <button type="submit">Set up secret key</button>
        </form>
      )}

      {status && status.configured && !status.unlocked && (
        <>
          <ul className="capability-list">
            <li className="unavailable">
              secret key: configured but <strong>locked</strong> — encrypted Gmail tokens cannot be
              opened until you unlock.
            </li>
          </ul>
          <form className="claim-form" onSubmit={(e) => void onUnlock(e)}>
            <input
              type="password"
              placeholder="passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button type="submit">Unlock</button>
          </form>
        </>
      )}

      {status && status.configured && status.unlocked && (
        <>
          <ul className="capability-list">
            <li className="ok">secret key: configured and unlocked</li>
          </ul>
          <div className="actions">
            <button
              type="button"
              onClick={() =>
                void lockSecretKey()
                  .then(onChanged)
                  .catch((err: unknown) => alert(err instanceof Error ? err.message : String(err)))
              }
            >
              Lock secret key
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function MailPanel({
  status,
  onChanged,
}: {
  status: MailConnectionStatusView | null;
  onChanged: () => void;
}) {
  const [clientId, setClientId] = useState('');

  async function onConfigure(e: React.FormEvent) {
    e.preventDefault();
    try {
      await configureMail(clientId);
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="panel">
      <h3>Gmail connection</h3>
      <p className="muted">
        A local, configuration-gated OAuth desktop connection using your own Google Cloud client id.
        Scopes requested: <code>gmail.readonly</code> and <code>gmail.send</code> only. Refresh
        tokens are stored encrypted behind the secret key above.
      </p>
      <p className="muted">
        Setup help:{' '}
        <a href="/docs/19-google-cloud-setup.md" target="_blank" rel="noopener noreferrer">
          owner setup guide (Google Cloud + Gmail)
        </a>{' '}
        ·{' '}
        <a
          href="https://developers.google.com/identity/protocols/oauth2/native-app"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google native-app OAuth documentation
        </a>
      </p>
      {status && (
        <ul className="capability-list">
          <li className={status.connected ? 'ok' : 'unavailable'}>
            status: {status.status} · {status.email ?? 'not connected'}
          </li>
          <li className="muted">scopes: {status.scopes.join(', ') || 'none granted'}</li>
          {status.blockedReason && <li className="denied">{status.blockedReason}</li>}
        </ul>
      )}

      {!status?.configured && (
        <form className="claim-form" onSubmit={(e) => void onConfigure(e)}>
          <input
            placeholder="Google Cloud OAuth desktop client id"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            required
          />
          <button type="submit">Configure</button>
        </form>
      )}

      {status?.authorizationUrl && (
        <div className="muted">
          <p>
            Open Google's authorization page and approve the requested scopes. The connection
            completes automatically on the loopback callback and no code needs to be copied.
          </p>
          <a
            className="button-link"
            href={status.authorizationUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Google authorization
          </a>
          <p>
            After authorizing, return here and{' '}
            <button type="button" onClick={() => void onChanged()}>
              refresh status
            </button>{' '}
            to see the connected account.
          </p>
        </div>
      )}

      {status?.configured && (
        <div className="actions">
          <button type="button" onClick={() => void revokeMail().then(onChanged)}>
            Revoke connection
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Mailbox search and owner-selected import. The owner searches by query and
 * picks a recognizable message from the results; the raw Gmail message/thread
 * ids never need to be copied or typed. Only the selected single message is
 * imported — never the whole mailbox.
 */
function MailboxPanel({
  status,
  imports,
  onChanged,
}: {
  status: MailConnectionStatusView | null;
  imports: MailImport[];
  onChanged: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MailSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [importId, setImportId] = useState('');
  const [body, setBody] = useState('');

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setSearching(true);
    setSearched(true);
    try {
      setResults(await searchMail(query));
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function onImport(hit: MailSearchHit) {
    try {
      await importMessage({ gmailMessageId: hit.id, gmailThreadId: hit.threadId });
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDraft(e: React.FormEvent) {
    e.preventDefault();
    try {
      await draftReply(importId, body);
      setBody('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  const connected = status?.connected === true;

  return (
    <div className="panel">
      <h3>Mailbox search &amp; import</h3>
      <p className="muted">
        Search the mailbox (e.g. <code>from:recruiter@example.com</code> or{' '}
        <code>subject:interview</code>) and select a message from the results to import just that
        one, with provenance and a read grant recorded. No message ids need to be copied.
      </p>

      {!connected && (
        <p className="muted">
          Connect Gmail above before searching. No live mailbox is touched without an authorized
          connection.
        </p>
      )}

      {connected && (
        <>
          <form className="search-form" onSubmit={(e) => void onSearch(e)}>
            <input
              placeholder="search query (Gmail search syntax)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              required
            />
            <button type="submit" disabled={searching}>
              {searching ? 'Searching…' : 'Search mailbox'}
            </button>
          </form>

          {searched && results.length === 0 && !searching && (
            <p className="muted">No messages matched that query.</p>
          )}

          <ul className="hit-list">
            {results.map((hit) => (
              <li key={`${hit.threadId}:${hit.id}`} className="claim-item">
                <span>
                  <strong>{hit.subject || '(no subject)'}</strong>
                  <span className="muted">
                    {' '}
                    from {hit.from || '(unknown sender)'}
                    {hit.date ? ` · ${hit.date}` : ''}
                  </span>
                </span>
                <button type="button" onClick={() => void onImport(hit)}>
                  Import message
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h4>Imported messages</h4>
      {imports.length === 0 && <p className="muted">Nothing imported yet.</p>}
      <ul className="grant-list">
        {imports.map((m) => (
          <li key={m.id}>
            <strong>{m.subject}</strong> <span className="muted">from {m.fromAddress}</span>
            <div className="muted">
              {m.source} · {m.provenance}
            </div>
            <div className="muted">{m.body.slice(0, 120)}</div>
          </li>
        ))}
      </ul>
      {imports.length > 0 && (
        <form className="claim-form" onSubmit={(e) => void onDraft(e)}>
          <select value={importId} onChange={(e) => setImportId(e.target.value)} required>
            <option value="">select import to reply to</option>
            {imports.map((m) => (
              <option key={m.id} value={m.id}>
                {m.subject} — {m.fromAddress}
              </option>
            ))}
          </select>
          <textarea
            placeholder="reply body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            required
          />
          <button type="submit">Draft reply (for approval)</button>
        </form>
      )}
    </div>
  );
}

/**
 * The complete send pipeline for `email_reply` drafts:
 * draft → submit → exact-payload approval → explicit act/disclose
 * authorization → dispatch → reconciliation of unknown outcomes. Nothing is
 * sent automatically: every transition is an explicit owner action, and the
 * recipient/thread/subject/body are pinned in the approved snapshot.
 */
function ReplyPipelinePanel({
  drafts,
  cases,
  actions,
  approvals,
  dispatches,
  onChanged,
}: {
  drafts: Draft[];
  cases: Case[];
  actions: Action[];
  approvals: Approval[];
  dispatches: MailDispatch[];
  onChanged: () => void;
}) {
  const [authorizedActionIds, setAuthorizedActionIds] = useState<ReadonlySet<string>>(new Set());
  const [lastReconcile, setLastReconcile] = useState<Record<string, string>>({});

  const replyDrafts = drafts.filter((d) => d.kind === 'email_reply');

  const actionByDraftId = new Map<string, Action>();
  for (const action of actions) {
    if (action.draftId) {
      actionByDraftId.set(action.draftId, action);
    }
  }
  const approvalById = new Map<string, Approval>();
  for (const approval of approvals) {
    approvalById.set(approval.id, approval);
  }
  const dispatchByActionId = new Map<string, MailDispatch>();
  for (const dispatch of dispatches) {
    dispatchByActionId.set(dispatch.actionId, dispatch);
  }
  const caseById = new Map<string, Case>();
  for (const caseRecord of cases) {
    caseById.set(caseRecord.id, caseRecord);
  }

  async function onAuthorize(actionId: string) {
    try {
      await authorizeSend(actionId);
      setAuthorizedActionIds((prev) => new Set(prev).add(actionId));
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDispatch(actionId: string) {
    try {
      const result = await dispatchMail(actionId);
      setLastReconcile((prev) => ({ ...prev, [actionId]: `dispatch: ${result.outcome}` }));
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onReconcile(actionId: string) {
    try {
      const result = await reconcileMail(actionId);
      setLastReconcile((prev) => ({
        ...prev,
        [actionId]: `${result.outcome}: ${result.evidence}`,
      }));
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="panel">
      <h3>Reply pipeline (draft → approve → authorize → dispatch → reconcile)</h3>
      <p className="muted">
        Each reply follows one explicit path. You approve the exact payload (recipient, thread,
        subject, body, version) before granting <code>act</code> + <code>disclose</code> for that
        send, and only then dispatch. An unknown send outcome stays pending and is reconciled by
        searching Sent for the recorded RFC Message-ID — absence is never treated as failure, and
        nothing is retried automatically.
      </p>

      {replyDrafts.length === 0 && (
        <p className="muted">
          No email replies yet. Import a message above and draft a reply to start the pipeline.
        </p>
      )}

      <ul className="grant-list">
        {replyDrafts.map((draft) => {
          // actionByDraftId is keyed by the action's draftId (i.e. draft.id).
          const action = draft.actionId ? (actionByDraftId.get(draft.id) ?? null) : null;
          const approval = draft.approvalId ? (approvalById.get(draft.approvalId) ?? null) : null;
          const dispatch = action ? (dispatchByActionId.get(action.id) ?? null) : null;
          const authorized = action ? authorizedActionIds.has(action.id) : false;
          // The pinned Gmail thread and in-reply-to reference live in the case
          // payload and are part of the exact-payload snapshot, so they are
          // shown next to recipient/subject/body before the owner approves.
          const caseRecord = caseById.get(draft.caseId) ?? null;
          const threadRef =
            typeof caseRecord?.payload.threadRef === 'string' ? caseRecord.payload.threadRef : null;
          const inReplyTo =
            typeof caseRecord?.payload.messageId === 'string' ? caseRecord.payload.messageId : null;
          return (
            <li key={draft.id}>
              <strong>{draft.subject}</strong> <span className="muted">to {draft.recipient}</span>{' '}
              <span className={`review-state ${draft.status}`}>draft: {draft.status}</span>
              <div className="muted">body: {draft.body}</div>
              {action && (
                <div className="muted">
                  action: {action.state} · v{action.version}
                  {lastReconcile[action.id] ? ` · ${lastReconcile[action.id]}` : ''}
                </div>
              )}
              {/* Step 1: submit the composed draft for approval. */}
              {draft.status === 'editing' && (
                <div className="actions">
                  <button type="button" onClick={() => void submitDraft(draft.id).then(onChanged)}>
                    Submit for approval
                  </button>
                </div>
              )}
              {/* Step 2: approve/reject the exact payload before anything else. */}
              {draft.status === 'awaiting_approval' && approval && (
                <div className="evidence-panel">
                  <div className="muted">
                    Exact payload for approval — recipient {approval.snapshot.recipient} · target{' '}
                    {approval.snapshot.target} · version {approval.snapshot.version} · payload hash{' '}
                    {approval.snapshot.payloadHash.slice(0, 12)}…
                  </div>
                  <div className="muted">
                    subject: {draft.subject} · body: {draft.body}
                  </div>
                  <div className="muted">
                    pinned Gmail thread: {threadRef ?? '(none)'} · in-reply-to:{' '}
                    {inReplyTo ?? '(none)'}
                  </div>
                  {approval.decision === 'pending' && (
                    <div className="actions">
                      <button
                        type="button"
                        onClick={() => void decideApproval(approval.id, 'approved').then(onChanged)}
                      >
                        Approve exact payload
                      </button>
                      <button
                        type="button"
                        onClick={() => void decideApproval(approval.id, 'rejected').then(onChanged)}
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {approval.decision !== 'pending' && (
                    <div className="muted">approval decision: {approval.decision}</div>
                  )}
                </div>
              )}
              {/* Step 3: explicitly authorize act + disclose, then dispatch. */}
              {draft.status === 'approved' && action && (
                <div className="actions">
                  {(action.state === 'Approved' || action.state === 'Queued') && (
                    <>
                      {!authorized && (
                        <button type="button" onClick={() => void onAuthorize(action.id)}>
                          Authorize send (act + disclose)
                        </button>
                      )}
                      {authorized && (
                        <button type="button" onClick={() => void onDispatch(action.id)}>
                          Dispatch now
                        </button>
                      )}
                    </>
                  )}
                  {(action.state === 'OutcomeUnknown' || action.state === 'Reconciling') && (
                    <button type="button" onClick={() => void onReconcile(action.id)}>
                      Reconcile outcome
                    </button>
                  )}
                  {action.state === 'ConfirmedSuccess' && <span className="ok">sent ✓</span>}
                  {action.state === 'ConfirmedFailure' && (
                    <span className="denied">send failed — review the error below</span>
                  )}
                  {![
                    'Approved',
                    'Queued',
                    'OutcomeUnknown',
                    'Reconciling',
                    'ConfirmedSuccess',
                    'ConfirmedFailure',
                  ].includes(action.state) && <span className="muted">state: {action.state}</span>}
                </div>
              )}
              {/* Dispatch record: attempt status, stable Message-ID, sent copy. */}
              {dispatch && (
                <div className="muted">
                  dispatch: {dispatch.status} · to {dispatch.toAddress} · rfc822 message-id{' '}
                  {dispatch.rfc822MessageId}
                  {dispatch.sentMessageId ? ` · sent message ${dispatch.sentMessageId}` : ''}
                  {dispatch.error ? ` · error: ${dispatch.error}` : ''}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Owner-assisted LinkedIn job application flow. The owner registers a source
 * with the real posting text plus company/location, prepares it (opens the
 * jobs case), then either generates a tailored draft through the provider with
 * claim-granular selected profile facts (a blocked/unavailable provider is
 * shown truthfully) or composes a manual draft. Drafts go through the same
 * review path as every other draft: revise, submit, approve the exact payload
 * (whose target pins the source link). Only a prepared source with a reviewed
 * draft can be handed off; submission and outcome are separate owner-reported
 * steps. No scraping, login, or automated submission exists.
 */
function JobPanel({
  jobs,
  imports,
  drafts,
  approvals,
  claims,
  providerStatus,
  onChanged,
}: {
  jobs: JobSource[];
  imports: MailImport[];
  drafts: Draft[];
  approvals: Approval[];
  claims: Claim[];
  providerStatus: ProviderStatus | null;
  onChanged: () => void;
}) {
  const [kind, setKind] = useState<'linkedin_link' | 'linkedin_alert'>('linkedin_link');
  const [ref, setRef] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [title, setTitle] = useState('');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [location, setLocation] = useState('');
  const [postingText, setPostingText] = useState('');
  const [selectedClaimIds, setSelectedClaimIds] = useState<ReadonlySet<string>>(new Set());
  const [manualSubject, setManualSubject] = useState('');
  const [manualBody, setManualBody] = useState('');
  const [editDraftId, setEditDraftId] = useState('');
  const [editBody, setEditBody] = useState('');
  const [lastDraftResult, setLastDraftResult] = useState<Record<string, string>>({});

  function toggleClaim(id: string) {
    setSelectedClaimIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const input: {
        kind: 'linkedin_link' | 'linkedin_alert';
        ref: string;
        jobUrl?: string;
        title?: string;
        role: string;
        company: string;
        location: string;
        postingText: string;
      } = { kind, ref, role, company, location, postingText };
      if (kind === 'linkedin_alert') {
        input.jobUrl = jobUrl;
      }
      if (title) {
        input.title = title;
      }
      await createJobSource(input);
      setRef('');
      setJobUrl('');
      setTitle('');
      setRole('');
      setCompany('');
      setLocation('');
      setPostingText('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onPrepare(id: string) {
    try {
      await prepareJobSource(id);
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onGenerate(id: string) {
    try {
      const result = await generateJobDraft(id, Array.from(selectedClaimIds));
      if (result.draft === null) {
        const reason = result.run.blockedReason ?? result.run.error ?? 'run failed';
        setLastDraftResult((prev) => ({
          ...prev,
          [id]: `provider produced no draft: ${reason}. Compose a manual draft below.`,
        }));
      } else {
        setLastDraftResult((prev) => ({ ...prev, [id]: '' }));
      }
      setSelectedClaimIds(new Set());
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onComposeManual(caseId: string, refUrl: string) {
    try {
      await createDraft(caseId, {
        kind: 'job_application',
        subject: manualSubject,
        body: manualBody,
        recipient: 'owner',
        target: refUrl,
      });
      setManualSubject('');
      setManualBody('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSaveRevision(draft: Draft) {
    try {
      await reviseDraft(draft.id, {
        subject: draft.subject,
        body: editBody,
        recipient: draft.recipient,
        target: draft.target,
      });
      setEditDraftId('');
      setEditBody('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onTransition(action: (id: string) => Promise<JobSource>, id: string) {
    try {
      await action(id);
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  const approvalById = new Map<string, Approval>();
  for (const approval of approvals) {
    approvalById.set(approval.id, approval);
  }
  const providerAvailable = providerStatus?.availability === 'available';

  return (
    <div className="panel">
      <h3>LinkedIn job sources (owner-assisted applications)</h3>
      <p className="muted">
        Paste a LinkedIn job link or choose an imported job-alert message, together with the actual
        posting text and company/location. You prepare the source, generate a tailored draft with
        selected profile facts (or compose one yourself), review and approve the exact payload, and
        then hand LinkedIn submission off to yourself — nothing is scraped, logged into, or
        submitted automatically.
      </p>
      <form className="claim-form" onSubmit={(e) => void onCreate(e)}>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="linkedin_link">linkedin_link</option>
          <option value="linkedin_alert">linkedin_alert</option>
        </select>
        {kind === 'linkedin_link' ? (
          <input
            placeholder="https://www.linkedin.com/jobs/view/…"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            required
          />
        ) : (
          <select value={ref} onChange={(e) => setRef(e.target.value)} required>
            <option value="">select an imported message (job alert)</option>
            {imports.map((m) => (
              <option key={m.id} value={m.id}>
                {m.subject} — {m.fromAddress}
              </option>
            ))}
          </select>
        )}
        {kind === 'linkedin_alert' && (
          <input
            placeholder="LinkedIn job URL from the alert (https://www.linkedin.com/jobs/view/…)"
            value={jobUrl}
            onChange={(e) => setJobUrl(e.target.value)}
            required
          />
        )}
        <input
          placeholder="role (e.g. backend engineer)"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          required
        />
        <input
          placeholder="company"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          required
        />
        <input
          placeholder="location"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          required
        />
        <input
          placeholder="title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          placeholder="actual job posting text (paste it from LinkedIn)"
          value={postingText}
          onChange={(e) => setPostingText(e.target.value)}
          maxLength={20000}
          rows={4}
          required
        />
        <button type="submit">Add source</button>
      </form>
      <ul className="grant-list">
        {jobs.map((j) => {
          const alertImport =
            j.kind === 'linkedin_alert' ? imports.find((m) => m.id === j.ref) : null;
          const caseDrafts = j.caseId
            ? drafts.filter((d) => d.caseId === j.caseId && d.kind === 'job_application')
            : [];
          return (
            <li key={j.id}>
              <strong>
                {j.role} at {j.company}
              </strong>{' '}
              <span className={`review-state ${j.status}`}>{j.status}</span>
              <div className="muted">
                {j.location} · {j.kind} ·{' '}
                {j.kind === 'linkedin_link' ? (
                  <a href={j.ref} target="_blank" rel="noopener noreferrer">
                    {j.ref}
                  </a>
                ) : (
                  <>
                    {alertImport ? `alert: ${alertImport.subject}` : j.ref} ·{' '}
                    {j.jobUrl ? (
                      <a href={j.jobUrl} target="_blank" rel="noopener noreferrer">
                        job link
                      </a>
                    ) : (
                      <span className="denied">no job link recorded</span>
                    )}
                  </>
                )}
              </div>
              <div className="muted">posting: {j.postingText.slice(0, 160)}</div>
              <div className="muted">
                prepared {j.preparedAt ?? 'no'} · handed off {j.handedOffAt ?? 'no'} · submitted{' '}
                {j.submittedAt ?? 'no'} · confirmed {j.confirmedAt ?? 'no'}
                {j.abandonedAt ? ` · abandoned ${j.abandonedAt}` : ''}
              </div>
              {j.status === 'pending_review' && (
                <div className="actions">
                  <button type="button" onClick={() => void onPrepare(j.id)}>
                    prepare application
                  </button>
                </div>
              )}
              {j.status === 'prepared' && (
                <div className="evidence-panel">
                  <p className="muted">
                    The source is prepared (case opened with your posting text and source link).
                    Generate a tailored draft with the provider using only the profile facts you
                    select, or compose a manual draft below. No placeholder material exists.
                  </p>
                  {providerStatus && !providerAvailable && (
                    <p className="denied">
                      provider {providerStatus.availability}: {providerStatus.reason ?? 'no reason'}{' '}
                      — provider-assisted drafting is unavailable; compose a manual draft instead.
                    </p>
                  )}
                  {!providerStatus && (
                    <p className="muted">
                      provider status unknown — provider-assisted drafting is not offered; compose a
                      manual draft.
                    </p>
                  )}
                  {providerAvailable && (
                    <div>
                      <p className="muted">
                        Select the profile facts to share with the provider (claim-granular: only
                        checked facts are authorized; the provider is told not to invent anything).
                      </p>
                      {claims.length === 0 ? (
                        <p className="muted">No current owner claims to select.</p>
                      ) : (
                        <ul className="grant-list">
                          {claims.map((claim) => (
                            <li key={claim.id}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={selectedClaimIds.has(claim.id)}
                                  onChange={() => toggleClaim(claim.id)}
                                />{' '}
                                {claim.field}: {claim.value}
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="actions">
                        <button type="button" onClick={() => void onGenerate(j.id)}>
                          Generate tailored draft
                        </button>
                      </div>
                      {lastDraftResult[j.id] && <p className="muted">{lastDraftResult[j.id]}</p>}
                    </div>
                  )}
                  <form
                    className="claim-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (j.caseId) {
                        void onComposeManual(j.caseId, j.jobUrl ?? j.ref).catch((err: unknown) =>
                          alert(err instanceof Error ? err.message : String(err)),
                        );
                      }
                    }}
                  >
                    <input
                      placeholder={`subject (e.g. Application: ${j.role} at ${j.company})`}
                      value={manualSubject}
                      onChange={(e) => setManualSubject(e.target.value)}
                      required
                    />
                    <textarea
                      placeholder="manual application draft body"
                      value={manualBody}
                      onChange={(e) => setManualBody(e.target.value)}
                      rows={4}
                      required
                    />
                    <button type="submit" disabled={!j.caseId}>
                      Compose manual draft
                    </button>
                  </form>
                </div>
              )}
              {caseDrafts.length > 0 && (
                <ul className="grant-list">
                  {caseDrafts.map((draft) => {
                    const approval = draft.approvalId
                      ? (approvalById.get(draft.approvalId) ?? null)
                      : null;
                    return (
                      <li key={draft.id}>
                        <strong>
                          {draft.kind} v{draft.revision} — {draft.subject}
                        </strong>{' '}
                        <span className={`review-state ${draft.status}`}>{draft.status}</span>
                        {draft.stale && <span className="denied"> · stale assumptions</span>}
                        <div className="muted">body: {draft.body}</div>
                        <div className="muted">target (source link): {draft.target}</div>
                        {draft.status === 'editing' && (
                          <div className="actions">
                            <button
                              type="button"
                              onClick={() => void submitDraft(draft.id).then(onChanged)}
                            >
                              submit for approval
                            </button>
                            {editDraftId === draft.id ? (
                              <>
                                <textarea
                                  value={editBody}
                                  onChange={(e) => setEditBody(e.target.value)}
                                  rows={4}
                                  required
                                />
                                <button type="button" onClick={() => void onSaveRevision(draft)}>
                                  save revision
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditDraftId('');
                                    setEditBody('');
                                  }}
                                >
                                  cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditDraftId(draft.id);
                                  setEditBody(draft.body);
                                }}
                              >
                                edit
                              </button>
                            )}
                          </div>
                        )}
                        {draft.status === 'awaiting_approval' && approval && (
                          <div className="evidence-panel">
                            <div className="muted">
                              Exact payload for approval — recipient {approval.snapshot.recipient} ·
                              target {approval.snapshot.target} · version{' '}
                              {approval.snapshot.version} · payload hash{' '}
                              {approval.snapshot.payloadHash.slice(0, 12)}…
                            </div>
                            {approval.decision === 'pending' && (
                              <div className="actions">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void decideApproval(approval.id, 'approved').then(onChanged)
                                  }
                                >
                                  Approve exact payload
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void decideApproval(approval.id, 'rejected').then(onChanged)
                                  }
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                            {approval.decision !== 'pending' && (
                              <div className="muted">approval decision: {approval.decision}</div>
                            )}
                          </div>
                        )}
                        {draft.status === 'approved' && !draft.stale && j.status === 'prepared' && (
                          <div className="actions">
                            <button
                              type="button"
                              onClick={() => void onTransition(handOffJobSource, j.id)}
                            >
                              hand off to owner (reviewed draft + source link)
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {j.status === 'handed_off' && (
                <div className="actions">
                  <span className="muted">
                    Handed off with a reviewed draft — submit on LinkedIn yourself, then report it.{' '}
                    {(j.jobUrl ?? j.ref) && (
                      <>
                        Source link:{' '}
                        <a href={j.jobUrl ?? j.ref} target="_blank" rel="noopener noreferrer">
                          {j.jobUrl ?? j.ref}
                        </a>
                      </>
                    )}
                  </span>
                  <button type="button" onClick={() => void onTransition(markJobSubmitted, j.id)}>
                    I submitted on LinkedIn
                  </button>
                </div>
              )}
              {j.status === 'submitted_by_owner' && (
                <div className="actions">
                  <button type="button" onClick={() => void onTransition(confirmJobSource, j.id)}>
                    confirm outcome
                  </button>
                </div>
              )}
              {j.status === 'confirmed' && <span className="ok">confirmed ✓</span>}
              {(j.status === 'pending_review' ||
                j.status === 'prepared' ||
                j.status === 'handed_off') && (
                <div className="actions">
                  <button type="button" onClick={() => void onTransition(abandonJobSource, j.id)}>
                    abandon
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {jobs.length === 0 && (
        <p className="muted">
          No job sources yet. Add a LinkedIn link or an imported job alert above.
        </p>
      )}
    </div>
  );
}
