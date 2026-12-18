import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { ThemeControl } from './ThemeControl';
import { hashFor, OLDER_SCREENS } from '../core/navigation';
import { SECTIONS } from '../sections';
import { ModelSettings } from './ModelSettings';
import { ReportSettings } from './ReportSettings';
import { SearchSettings } from './SearchSettings';
import { SecretsSettings } from './SecretsSettings';
import { VoiceSettings } from './VoiceSettings';
import type {
  CandidateClaim,
  Claim,
  ProviderRun,
  ProviderStatus,
  ProviderUsage,
} from '@alter-ego/shared';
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
import { listCurrent } from '../api/knowledge';

/**
 * Honest provider status: availability (available / blocked / unavailable),
 * auth mode, effective sandbox, run progress, audited usage, and candidate
 * memory claims awaiting owner acceptance.
 */
export function ProviderView({ children }: { children?: ReactNode }) {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [runs, setRuns] = useState<ProviderRun[]>([]);
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [claims, setClaims] = useState<CandidateClaim[]>([]);
  const [cases, setCases] = useState<{ id: string; domain: string }[]>([]);
  const [caseId, setCaseId] = useState('');
  const [ownerClaims, setOwnerClaims] = useState<Claim[]>([]);
  const [selectedClaimIds, setSelectedClaimIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, r, u, c, cs, cl] = await Promise.all([
        fetchProviderStatus(),
        listProviderRuns(),
        listProviderUsage(),
        listCandidateClaims(),
        listCases(),
        listCurrent(),
      ]);
      setStatus(s);
      setRuns(r);
      setUsage(u);
      setClaims(c);
      setCases(cs.map((x) => ({ id: x.id, domain: x.domain })));
      setOwnerClaims(cl);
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
      await grantCaseAccess(caseId, Array.from(selectedClaimIds));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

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
    <div className="view">
      {error && (
        <div className="error-block" role="alert">
          <div className="panel-heading">
            <h2>Previous settings remain active.</h2>
          </div>
          <p>{error}</p>
        </div>
      )}

      <section className="panel">
        <div className="panel-heading">
          <h2>Display</h2>
        </div>
        <ThemeControl />
      </section>

      <SecretsSettings />
      <ModelSettings />
      <ReportSettings />
      <SearchSettings />
      <VoiceSettings />

      <details className="technical">
        <summary>
          Technical details
          <Icon name="expand" />
        </summary>
        {children}

        <section className="panel" aria-labelledby="older-pages">
          <div className="panel-heading">
            <h2 id="older-pages">Older pages</h2>
          </div>
          <p className="muted">
            From the first version of the app. Nothing new uses them; they stay so that what is
            stored in them can still be read.
          </p>
          <ul className="link-rows">
            {OLDER_SCREENS.map((screen) => {
              const section = SECTIONS.find((item) => item.id === screen);
              return (
                <li key={screen}>
                  <a href={hashFor(screen)}>
                    <span>{section?.label ?? screen}</span>
                    <span className="muted">{section?.description}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Provider</h2>
          </div>
          {status ? (
            <ul className="list">
              <li className="list-row">availability: {status.availability}</li>
              <li className="list-row">auth mode: {status.authMode}</li>
              <li className="list-row">account: {status.accountType ?? 'unknown'}</li>
              <li className="list-row">
                effective sandbox: {status.effectiveSandboxMode ?? 'n/a'}
              </li>
              {status.reason && <li className="list-row">reason: {status.reason}</li>}
            </ul>
          ) : (
            <p className="notice">Loading provider status…</p>
          )}
          <div className="row-actions">
            <button type="button" className="btn" onClick={() => void onProbe()}>
              Re-probe isolation
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Draft run</h2>
          </div>
          <div className="inline-form">
            <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
              <option value="">select case</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.domain}
                </option>
              ))}
            </select>
            <button type="button" className="btn" disabled={!caseId} onClick={() => void onDraft()}>
              Run bounded draft
            </button>
            <button type="button" className="btn" disabled={!caseId} onClick={() => void onGrant()}>
              Grant case processing + selected claims
            </button>
          </div>
          <p className="notice">
            Select the specific claims to authorize for this case. Claim access is claim-granular:
            only checked claims are shared with the provider; unselected claims stay hidden even
            when they belong to the same owner subject.
          </p>
          {ownerClaims.length === 0 ? (
            <p className="notice">No current owner claims to select.</p>
          ) : (
            <ul className="list">
              {ownerClaims.map((claim) => (
                <li key={claim.id} className="list-row">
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
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Runs</h2>
          </div>
          <ul className="list">
            {runs.map((run) => (
              <li key={run.id} className="list-row">
                <strong>
                  {run.kind} · {run.state}
                </strong>{' '}
                <span className="row-sub">{run.createdAt}</span>
                {run.blockedReason && <span className="row-sub"> · {run.blockedReason}</span>}
                {run.error && <span className="row-sub"> · {run.error}</span>}
                {run.state === 'running' && (
                  <button type="button" className="btn" onClick={() => void onCancel(run.id)}>
                    cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
          {runs.length === 0 && <p className="notice">No provider runs yet.</p>}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Usage</h2>
          </div>
          <ul className="list">
            {usage.map((u) => (
              <li key={u.id} className="list-row">
                {u.model} · in {u.inputTokens} / out {u.outputTokens}
              </li>
            ))}
          </ul>
          {usage.length === 0 && <p className="notice">No usage recorded.</p>}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <h2>Candidate memory claims</h2>
          </div>
          <ul className="list">
            {claims.map((claim) => (
              <li key={claim.id} className="list-row">
                <strong>
                  {claim.field}: {claim.value}
                </strong>{' '}
                <span
                  className={`chip ${claim.state === 'accepted' ? 'succeeded' : claim.state === 'rejected' ? 'failed' : 'queued'}`}
                >
                  {claim.state}
                </span>
                <div className="row-sub">{claim.proposal}</div>
                {claim.state === 'pending' && (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onDecide(claim.id, 'accepted')}
                    >
                      accept
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onDecide(claim.id, 'rejected')}
                    >
                      reject
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {claims.length === 0 && (
            <p className="notice">
              No candidate claims. Automatic memory extraction is not implemented, so the provider
              does not propose memory; any claim here would require owner acceptance before it
              becomes memory.
            </p>
          )}
        </section>
      </details>
    </div>
  );
}
