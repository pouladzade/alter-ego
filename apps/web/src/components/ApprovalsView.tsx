import { useCallback, useEffect, useState } from 'react';
import type { Approval, Draft } from '@alter-ego/shared';
import { listApprovals } from '../api/authority';
import { decideApproval, listDrafts, revokeApproval } from '../api/domains';

/**
 * Owner-facing approval queue: review the exact payload (draft content), approve,
 * reject, or revoke. Approving authorizes only the pinned snapshot; an edit
 * creates a new revision and requires a fresh decision.
 */
export function ApprovalsView() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [a, d] = await Promise.all([listApprovals(), listDrafts()]);
      setApprovals(a);
      setDrafts(d);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const draftByApproval = new Map<string, Draft>();
  for (const draft of drafts) {
    if (draft.approvalId) {
      draftByApproval.set(draft.approvalId, draft);
    }
  }

  return (
    <div>
      {error && (
        <div className="error-block" role="alert">
          <h3>Request changed. Review updated request.</h3>
          <p>{error}</p>
        </div>
      )}
      {busy && <p className="notice">Recording approval.</p>}
      {approvals.length === 0 && !busy ? (
        <p className="empty">No pending approvals.</p>
      ) : (
        <ul className="list">
          {approvals.map((approval) => {
            const draft = draftByApproval.get(approval.id);
            return (
              <li key={approval.id} className="list-row">
                <span className={`chip ${decisionChip(approval.decision)}`}>
                  {approval.decision}
                </span>
                <span className="row-title">
                  recipient {approval.snapshot.recipient} · {approval.snapshot.target} · v
                  {approval.snapshot.version}
                </span>
                {draft && (
                  <span className="row-sub">
                    subject: {draft.subject} · body: {draft.body}
                  </span>
                )}
                {!draft && (
                  <span className="row-sub">
                    payload hash {approval.snapshot.payloadHash.slice(0, 12)}…
                  </span>
                )}
                {approval.revokedAt && (
                  <span className="row-sub">revoked: {approval.revokedReason ?? ''}</span>
                )}
                {approval.validUntil && (
                  <span className="row-sub">expires {approval.validUntil}</span>
                )}
                {approval.decision === 'pending' && (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy}
                      onClick={() => {
                        void act(() =>
                          decideApproval(approval.id, 'approved').then(() => undefined),
                        );
                      }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => {
                        void act(() =>
                          decideApproval(approval.id, 'rejected').then(() => undefined),
                        );
                      }}
                    >
                      Reject
                    </button>
                  </div>
                )}
                {approval.decision === 'approved' && !approval.revokedAt && (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => {
                        void act(() =>
                          revokeApproval(approval.id, 'revoked from UI').then(() => undefined),
                        );
                      }}
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function decisionChip(decision: string): string {
  if (decision === 'approved') return 'success';
  if (decision === 'pending') return 'warning';
  if (decision === 'rejected') return 'danger';
  return 'neutral';
}
