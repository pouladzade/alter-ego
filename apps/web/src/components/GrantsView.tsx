import { useCallback, useEffect, useState } from 'react';
import type { Grant, Permission } from '@alter-ego/shared';
import { createGrant, listGrants, revokeGrant } from '../api/authority';

const PERMS: readonly Permission[] = ['read', 'process', 'disclose', 'act'];

/** Owner-facing view of scoped grants, with create and revoke controls. */
export function GrantsView() {
  const [grants, setGrants] = useState<Grant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [granteeKind, setGranteeKind] = useState('run');
  const [granteeId, setGranteeId] = useState('');
  const [perm, setPerm] = useState<Permission>('read');
  const [resourceKind, setResourceKind] = useState('document');
  const [resourceId, setResourceId] = useState('');
  const [purpose, setPurpose] = useState('');

  const refresh = useCallback(async () => {
    try {
      setGrants(await listGrants());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const submit = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await createGrant({
        granteeKind,
        granteeId,
        perm,
        resourceKind,
        resourceId,
        purpose,
      });
      setGranteeId('');
      setResourceId('');
      setPurpose('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [granteeKind, granteeId, perm, resourceKind, resourceId, purpose, refresh]);

  const revoke = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await revokeGrant(id, 'revoked from UI');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {error && (
        <div className="error-block" role="alert">
          <h3>Grant could not be revoked.</h3>
          <p>{error}</p>
        </div>
      )}

      <section className="panel">
        <div className="panel-heading">
          <h2>Add grant</h2>
        </div>
        <div className="form">
          <div className="field">
            <label htmlFor="grant-grantee-kind">Grantee kind</label>
            <select
              id="grant-grantee-kind"
              value={granteeKind}
              onChange={(e) => setGranteeKind(e.target.value)}
            >
              <option value="run">run</option>
              <option value="agent">agent</option>
              <option value="case">case</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="grant-grantee-id">Grantee id</label>
            <input
              id="grant-grantee-id"
              value={granteeId}
              onChange={(e) => setGranteeId(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="grant-perm">Permission</label>
            <select
              id="grant-perm"
              value={perm}
              onChange={(e) => setPerm(e.target.value as Permission)}
            >
              {PERMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="grant-resource-kind">Resource kind</label>
            <input
              id="grant-resource-kind"
              value={resourceKind}
              onChange={(e) => setResourceKind(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="grant-resource-id">Resource id</label>
            <input
              id="grant-resource-id"
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="grant-purpose">Purpose</label>
            <input
              id="grant-purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          </div>
          <div>
            <button
              type="button"
              className="btn primary"
              onClick={() => void submit()}
              disabled={busy || !granteeId || !resourceId || !purpose}
            >
              Add grant
            </button>
          </div>
        </div>
      </section>

      {!loaded ? (
        <p className="notice">Loading grants.</p>
      ) : grants.length === 0 ? (
        <p className="empty">No grants recorded.</p>
      ) : (
        <ul className="list">
          {grants.map((grant) => (
            <li key={grant.id} className="list-row">
              <span className="chip neutral">{grant.perm}</span>
              <span className="row-title">
                {grant.resourceKind}:{grant.resourceId} for {grant.granteeKind}:{grant.granteeId}
              </span>
              <span className="row-sub">{grant.purpose}</span>
              {grant.revokedAt && <span className="row-sub">revoked</span>}
              {grant.validUntil && <span className="row-sub">until {grant.validUntil}</span>}
              {!grant.revokedAt && (
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void revoke(grant.id)}
                  >
                    Revoke
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
