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

  const draftByApproval = new Map<string, Draft>();
  for (const draft of drafts) {
    if (draft.approvalId) {
      draftByApproval.set(draft.approvalId, draft);
    }
  }

  return (
    <div>
      <h3>Approval queue</h3>
      <p className="muted">
        Each approval binds an exact payload, recipient, target, and version via an immutable
        snapshot. Approving authorizes only that snapshot; any later edit requires a new approval.
      </p>
      {error && <p className="error">{error}</p>}
      <ul className="approval-list">
        {approvals.map((approval) => {
          const draft = draftByApproval.get(approval.id);
          return (
            <li key={approval.id} className={approval.decision}>
              <div>
                <strong>{approval.decision}</strong> · recipient {approval.snapshot.recipient} ·{' '}
                {approval.snapshot.target} · v{approval.snapshot.version}
              </div>
              {draft && (
                <div className="muted">
                  subject: {draft.subject} · body: {draft.body}
                </div>
              )}
              {!draft && (
                <div className="muted">
                  payload hash {approval.snapshot.payloadHash.slice(0, 12)}…
                </div>
              )}
              {approval.revokedAt && (
                <div className="denied">revoked: {approval.revokedReason ?? ''}</div>
              )}
              {approval.validUntil && <div className="muted">expires {approval.validUntil}</div>}
              {approval.decision === 'pending' && (
                <div className="actions">
                  <button
                    type="button"
                    onClick={() => void decideApproval(approval.id, 'approved').then(refresh)}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void decideApproval(approval.id, 'rejected').then(refresh)}
                  >
                    Reject
                  </button>
                </div>
              )}
              {approval.decision === 'approved' && !approval.revokedAt && (
                <div className="actions">
                  <button
                    type="button"
                    onClick={() =>
                      void revokeApproval(approval.id, 'revoked from UI').then(refresh)
                    }
                  >
                    Revoke
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {approvals.length === 0 && <p className="muted">No approvals yet.</p>}
    </div>
  );
}
