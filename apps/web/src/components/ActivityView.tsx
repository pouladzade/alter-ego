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
    <div className="view">
      {error && (
        <div className="error-block" role="alert">
          <h3>Activity could not be loaded.</h3>
          <p>{error}</p>
        </div>
      )}
      <section className="panel">
        {items.length === 0 ? (
          <p className="empty">No activity yet.</p>
        ) : (
          <ul className="list">
            {items.map((item) => (
              <li key={`${item.kind}:${item.id}`} className="list-row">
                <span className="row-title">{item.action}</span>
                <span className="row-sub">
                  <time className="mono">{item.occurredAt}</time> · {item.kind}
                  {item.targetId ? ` · ${item.targetType}:${item.targetId}` : ''}
                </span>
                {item.decision && (
                  <span>
                    <span className={`chip ${item.decision === 'allow' ? 'succeeded' : 'failed'}`}>
                      {item.decision === 'allow' ? 'Allowed' : 'Denied'}
                    </span>
                  </span>
                )}
                {item.reason && <span className="row-sub">{item.reason}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
