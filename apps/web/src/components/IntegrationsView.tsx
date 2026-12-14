import { useCallback, useEffect, useState } from 'react';
import type {
  Action,
  Approval,
  Draft,
  JobSource,
  MailConnectionStatusView,
  MailDispatch,
  MailImport,
  MailSearchHit,
  SecretKeyStatus,
} from '@alter-ego/shared';
import { listActions, listApprovals } from '../api/authority';
import { decideApproval, listDrafts, submitDraft } from '../api/domains';
import {
  authorizeSend,
  configureMail,
  confirmJobSource,
  createJobSource,
  dispatchMail,
  draftReply,
  fetchMailStatus,
  fetchSecretKeyStatus,
  handOffJobSource,
  importMessage,
  listDispatches,
  listImports,
  listJobSources,
  lockSecretKey,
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
 */
export function IntegrationsView() {
  const [mail, setMail] = useState<MailConnectionStatusView | null>(null);
  const [key, setKey] = useState<SecretKeyStatus | null>(null);
  const [imports, setImports] = useState<MailImport[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [actions, setActions] = useState<Action[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [dispatches, setDispatches] = useState<MailDispatch[]>([]);
  const [jobs, setJobs] = useState<JobSource[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [m, k, im, dr, ac, ap, di, j] = await Promise.all([
        fetchMailStatus(),
        fetchSecretKeyStatus(),
        listImports(),
        listDrafts(),
        listActions(),
        listApprovals(),
        listDispatches(),
        listJobSources(),
      ]);
      setMail(m);
      setKey(k);
      setImports(im);
      setDrafts(dr);
      setActions(ac);
      setApprovals(ap);
      setDispatches(di);
      setJobs(j);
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
        actions={actions}
        approvals={approvals}
        dispatches={dispatches}
        onChanged={() => void refresh()}
      />
      <JobPanel jobs={jobs} onChanged={() => void refresh()} />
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
  actions,
  approvals,
  dispatches,
  onChanged,
}: {
  drafts: Draft[];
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

function JobPanel({ jobs, onChanged }: { jobs: JobSource[]; onChanged: () => void }) {
  const [kind, setKind] = useState<'linkedin_link' | 'linkedin_alert'>('linkedin_link');
  const [ref, setRef] = useState('');
  const [title, setTitle] = useState('');
  const [role, setRole] = useState('');

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const input: {
        kind: 'linkedin_link' | 'linkedin_alert';
        ref: string;
        title?: string;
        role: string;
      } = { kind, ref, role };
      if (title) {
        input.title = title;
      }
      await createJobSource(input);
      setRef('');
      setTitle('');
      setRole('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="panel">
      <h3>LinkedIn job sources</h3>
      <p className="muted">
        Paste a LinkedIn job link or register a LinkedIn job-alert email imported from Gmail. We
        prepare materials and hand LinkedIn submission off to you — no scraping, login, or
        automation. Attempted vs confirmed is recorded truthfully.
      </p>
      <form className="claim-form" onSubmit={(e) => void onCreate(e)}>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="linkedin_link">linkedin_link</option>
          <option value="linkedin_alert">linkedin_alert</option>
        </select>
        <input
          placeholder={kind === 'linkedin_link' ? 'LinkedIn URL' : 'imported mail id'}
          value={ref}
          onChange={(e) => setRef(e.target.value)}
          required
        />
        <input placeholder="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input placeholder="role" value={role} onChange={(e) => setRole(e.target.value)} required />
        <button type="submit">Add source</button>
      </form>
      <ul className="grant-list">
        {jobs.map((j) => (
          <li key={j.id}>
            <strong>{j.role}</strong> <span className={`review-state ${j.status}`}>{j.status}</span>
            <div className="muted">
              {j.kind} · {j.ref} · attempted {j.attemptedAt ?? 'no'} · confirmed{' '}
              {j.confirmedAt ?? 'no'}
            </div>
            <div className="actions">
              {j.status === 'pending_review' && (
                <button type="button" onClick={() => void prepareJobSource(j.id).then(onChanged)}>
                  prepare
                </button>
              )}
              {j.status === 'prepared' && (
                <button type="button" onClick={() => void handOffJobSource(j.id).then(onChanged)}>
                  hand off to owner
                </button>
              )}
              {j.status === 'handed_off' && (
                <button type="button" onClick={() => void confirmJobSource(j.id).then(onChanged)}>
                  owner confirms submission
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
