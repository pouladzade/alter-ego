import { useCallback, useEffect, useState } from 'react';
import type { CandidateClaim, ProviderRun, ProviderStatus, ProviderUsage } from '@alter-ego/shared';
import {
  cancelProviderRun,
  decideCandidateClaim,
  fetchProviderStatus,
  grantCaseAccess,
  listCandidateClaims,
  listProviderRuns,
  listProviderUsage,
  probeProvider,
  runDraft,
} from '../api/provider';
import { listCases } from '../api/domains';
import { getOwner } from '../api/knowledge';

/**
 * Honest provider status: availability (available / blocked / unavailable),
 * auth mode, effective sandbox, run progress, audited usage, and candidate
 * memory claims awaiting owner acceptance.
 */
export function ProviderView() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [runs, setRuns] = useState<ProviderRun[]>([]);
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [claims, setClaims] = useState<CandidateClaim[]>([]);
  const [cases, setCases] = useState<{ id: string; domain: string }[]>([]);
  const [caseId, setCaseId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, r, u, c, cs] = await Promise.all([
        fetchProviderStatus(),
        listProviderRuns(),
        listProviderUsage(),
        listCandidateClaims(),
        listCases(),
      ]);
      setStatus(s);
      setRuns(r);
      setUsage(u);
      setClaims(c);
      setCases(cs.map((x) => ({ id: x.id, domain: x.domain })));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onProbe() {
    try {
      setStatus(await probeProvider());
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDraft() {
    if (!caseId) return;
    try {
      await runDraft(caseId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onGrant() {
    if (!caseId) return;
    try {
      const owner = await getOwner();
      await grantCaseAccess(caseId, [owner.id]);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onCancel(id: string) {
    try {
      await cancelProviderRun(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDecide(id: string, decision: 'accepted' | 'rejected') {
    try {
      await decideCandidateClaim(id, decision);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div>
      {error && <p className="error">{error}</p>}

      <section className="panel">
        <h3>Provider</h3>
        {status ? (
          <ul className="capability-list">
            <li className={status.availability === 'available' ? 'ok' : 'unavailable'}>
              availability: {status.availability}
            </li>
            <li>auth mode: {status.authMode}</li>
            <li>account: {status.accountType ?? 'unknown'}</li>
            <li>effective sandbox: {status.effectiveSandboxMode ?? 'n/a'}</li>
            {status.reason && <li className="denied">reason: {status.reason}</li>}
          </ul>
        ) : (
          <p className="muted">Loading provider status…</p>
        )}
        <div className="actions">
          <button type="button" onClick={() => void onProbe()}>
            Re-probe isolation
          </button>
        </div>
      </section>

      <section className="panel">
        <h3>Draft run</h3>
        <div className="claim-form">
          <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
            <option value="">select case</option>
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.domain}
              </option>
            ))}
          </select>
          <button type="button" disabled={!caseId} onClick={() => void onDraft()}>
            Run bounded draft
          </button>
          <button type="button" disabled={!caseId} onClick={() => void onGrant()}>
            Grant case processing + owner memory
          </button>
        </div>
      </section>

      <section className="panel">
        <h3>Runs</h3>
        <ul className="grant-list">
          {runs.map((run) => (
            <li key={run.id}>
              <strong>
                {run.kind} · {run.state}
              </strong>{' '}
              <span className="muted">{run.createdAt}</span>
              {run.blockedReason && <span className="denied"> · {run.blockedReason}</span>}
              {run.error && <span className="denied"> · {run.error}</span>}
              {run.state === 'running' && (
                <button type="button" onClick={() => void onCancel(run.id)}>
                  cancel
                </button>
              )}
            </li>
          ))}
        </ul>
        {runs.length === 0 && <p className="muted">No provider runs yet.</p>}
      </section>

      <section className="panel">
        <h3>Usage</h3>
        <ul className="grant-list">
          {usage.map((u) => (
            <li key={u.id}>
              {u.model} · in {u.inputTokens} / out {u.outputTokens}
            </li>
          ))}
        </ul>
        {usage.length === 0 && <p className="muted">No usage recorded.</p>}
      </section>

      <section className="panel">
        <h3>Candidate memory claims</h3>
        <ul className="grant-list">
          {claims.map((claim) => (
            <li key={claim.id}>
              <strong>
                {claim.field}: {claim.value}
              </strong>{' '}
              <span className={`review-state ${claim.state}`}>{claim.state}</span>
              <div className="muted">{claim.proposal}</div>
              {claim.state === 'pending' && (
                <div className="actions">
                  <button type="button" onClick={() => void onDecide(claim.id, 'accepted')}>
                    accept
                  </button>
                  <button type="button" onClick={() => void onDecide(claim.id, 'rejected')}>
                    reject
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {claims.length === 0 && (
          <p className="muted">
            No candidate claims. Automatic memory extraction is not implemented, so the provider
            does not propose memory; any claim here would require owner acceptance before it becomes
            memory.
          </p>
        )}
      </section>
    </div>
  );
}
