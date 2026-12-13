import { useCallback, useEffect, useState } from 'react';
import type { AuditEntry } from '@alter-ego/shared';
import { listAudit } from '../api/authority';

/** Append-only audit of every authority decision and external effect. */
export function ActivityView() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setEntries(await listAudit(200));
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
      <h3>Activity audit</h3>
      <p className="muted">Append-only record of authority decisions.</p>
      {error && <p className="error">{error}</p>}
      <ul className="audit-list">
        {entries.map((entry) => (
          <li key={entry.id} className={entry.decision}>
            <span>{entry.createdAt}</span>
            <strong>{entry.action}</strong>
            <span className={entry.decision === 'allow' ? 'ok' : 'denied'}>{entry.decision}</span>
            {entry.targetId && (
              <span className="muted">
                {entry.targetType}:{entry.targetId}
              </span>
            )}
            {entry.reason && <span className="muted">{entry.reason}</span>}
          </li>
        ))}
      </ul>
      {entries.length === 0 && <p className="muted">No activity yet.</p>}
    </div>
  );
}
