import { useCallback, useEffect, useState } from 'react';
import type { ActivityItem } from '@alter-ego/shared';
import { listActivity } from '../api/domains';

/**
 * Activity timeline of actual events and audit decisions — runs, actions,
 * approvals, case transitions — never fabricated metrics.
 */
export function ActivityView() {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setItems(await listActivity(200));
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
      <h3>Activity timeline</h3>
      <p className="muted">Append-only record of authority decisions and case events.</p>
      {error && <p className="error">{error}</p>}
      <ul className="audit-list">
        {items.map((item) => (
          <li key={`${item.kind}:${item.id}`} className={item.decision === 'deny' ? 'denied' : ''}>
            <span>{item.occurredAt}</span>
            <strong>{item.action}</strong>
            <span className="muted">{item.kind}</span>
            {item.decision && (
              <span className={item.decision === 'allow' ? 'ok' : 'denied'}>{item.decision}</span>
            )}
            {item.targetId && (
              <span className="muted">
                {item.targetType}:{item.targetId}
              </span>
            )}
            {item.reason && <span className="muted">{item.reason}</span>}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p className="muted">No activity yet.</p>}
    </div>
  );
}
