import { useCallback, useEffect, useState } from 'react';
import type { Approval } from '@alter-ego/shared';
import { decideApproval, listApprovals } from '../api/authority';

/** Owner-facing approval queue: review exact payloads and approve or reject. */
export function ApprovalsView() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setApprovals(await listApprovals());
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
      <h3>Approval queue</h3>
      <p className="muted">
        Each approval binds an exact payload, recipient, target, and version via an immutable
        snapshot. Approving authorizes only that snapshot; any later edit requires a new approval.
      </p>
      {error && <p className="error">{error}</p>}
      <ul className="approval-list">
        {approvals.map((approval) => (
          <li key={approval.id} className={approval.decision}>
            <div>
              <strong>{approval.decision}</strong> · recipient {approval.snapshot.recipient} ·{' '}
              {approval.snapshot.target} · v{approval.snapshot.version}
            </div>
            <div className="muted">payload hash {approval.snapshot.payloadHash.slice(0, 12)}…</div>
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
          </li>
        ))}
      </ul>
      {approvals.length === 0 && <p className="muted">No approvals yet.</p>}
    </div>
  );
}
