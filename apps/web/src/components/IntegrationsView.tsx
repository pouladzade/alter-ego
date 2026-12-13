import { useCallback, useEffect, useState } from 'react';
import type { JobSource, MailConnectionStatusView, MailImport } from '@alter-ego/shared';
import {
  completeMailOAuth,
  configureMail,
  createJobSource,
  confirmJobSource,
  draftReply,
  fetchMailStatus,
  handOffJobSource,
  importMessage,
  listImports,
  listJobSources,
  prepareJobSource,
  revokeMail,
} from '../api/integrations';

/**
 * Gmail connector + LinkedIn-assisted job source. Shows truthful connection
 * status, selected-thread import, reply drafting, and blocked reasons. No live
 * account action is performed; LinkedIn submission is handed off to the owner.
 */
export function IntegrationsView() {
  const [mail, setMail] = useState<MailConnectionStatusView | null>(null);
  const [imports, setImports] = useState<MailImport[]>([]);
  const [jobs, setJobs] = useState<JobSource[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [m, im, j] = await Promise.all([fetchMailStatus(), listImports(), listJobSources()]);
      setMail(m);
      setImports(im);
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
      <MailPanel status={mail} onChanged={() => void refresh()} />
      <ImportPanel imports={imports} onChanged={() => void refresh()} />
      <JobPanel jobs={jobs} onChanged={() => void refresh()} />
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
  const [code, setCode] = useState('');
  const [state, setState] = useState('');

  async function onConfigure(e: React.FormEvent) {
    e.preventDefault();
    try {
      await configureMail(clientId);
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onComplete(e: React.FormEvent) {
    e.preventDefault();
    try {
      await completeMailOAuth(code, state);
      setCode('');
      setState('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="panel">
      <h3>Gmail</h3>
      <p className="muted">
        A local, configuration-gated OAuth desktop connection using your own Google Cloud client id.
        Scopes requested: <code>gmail.readonly</code> and <code>gmail.send</code> only.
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
            Open this URL in a browser, authorize, then paste the <code>code</code> and{' '}
            <code>state</code> from the redirect below:
          </p>
          <pre className="muted">{status.authorizationUrl}</pre>
          <form className="claim-form" onSubmit={(e) => void onComplete(e)}>
            <input
              placeholder="authorization code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
            <input
              placeholder="state"
              value={state}
              onChange={(e) => setState(e.target.value)}
              required
            />
            <button type="submit">Complete connection</button>
          </form>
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

function ImportPanel({ imports, onChanged }: { imports: MailImport[]; onChanged: () => void }) {
  const [gmailMessageId, setGmailMessageId] = useState('');
  const [gmailThreadId, setGmailThreadId] = useState('');
  const [importId, setImportId] = useState('');
  const [body, setBody] = useState('');

  async function onImport(e: React.FormEvent) {
    e.preventDefault();
    try {
      await importMessage({ gmailMessageId, gmailThreadId });
      setGmailMessageId('');
      setGmailThreadId('');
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

  return (
    <div className="panel">
      <h3>Imported mail (owner-selected)</h3>
      <p className="muted">
        Import one message at a time by Gmail id (never the whole mailbox). Bodies are sanitized.
      </p>
      <form className="claim-form" onSubmit={(e) => void onImport(e)}>
        <input
          placeholder="gmail message id"
          value={gmailMessageId}
          onChange={(e) => setGmailMessageId(e.target.value)}
          required
        />
        <input
          placeholder="gmail thread id"
          value={gmailThreadId}
          onChange={(e) => setGmailThreadId(e.target.value)}
          required
        />
        <button type="submit">Import</button>
      </form>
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
