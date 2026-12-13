import { useCallback, useEffect, useState } from 'react';
import type { Grant, Permission } from '@alter-ego/shared';
import { createGrant, listGrants, revokeGrant } from '../api/authority';

const PERMS: readonly Permission[] = ['read', 'process', 'disclose', 'act'];

/** Owner-facing view of scoped grants, with create and revoke controls. */
export function GrantsView() {
  const [grants, setGrants] = useState<Grant[]>([]);
  const [error, setError] = useState<string | null>(null);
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
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const submit = useCallback(async () => {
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
    }
  }, [granteeKind, granteeId, perm, resourceKind, resourceId, purpose, refresh]);

  return (
    <div>
      <h3>Grants</h3>
      <p className="muted">
        A grant authorizes one grantee (run, agent, or case) to perform one permission
        (read/process/disclose/act) over one resource. Workers are deny-by-default.
      </p>
      <div className="grant-form">
        <select value={granteeKind} onChange={(e) => setGranteeKind(e.target.value)}>
          <option value="run">run</option>
          <option value="agent">agent</option>
          <option value="case">case</option>
        </select>
        <input
          placeholder="grantee id"
          value={granteeId}
          onChange={(e) => setGranteeId(e.target.value)}
        />
        <select value={perm} onChange={(e) => setPerm(e.target.value as Permission)}>
          {PERMS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          placeholder="resource kind"
          value={resourceKind}
          onChange={(e) => setResourceKind(e.target.value)}
        />
        <input
          placeholder="resource id"
          value={resourceId}
          onChange={(e) => setResourceId(e.target.value)}
        />
        <input placeholder="purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!granteeId || !resourceId || !purpose}
        >
          Grant
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <ul className="grant-list">
        {grants.map((grant) => (
          <li key={grant.id} className={grant.revokedAt ? 'revoked' : ''}>
            <strong>{grant.perm}</strong> on {grant.resourceKind}:{grant.resourceId} for{' '}
            {grant.granteeKind}:{grant.granteeId} ({grant.purpose})
            {grant.revokedAt ? ' — revoked' : ''}
            {grant.validUntil ? ` — until ${grant.validUntil}` : ''}
            {!grant.revokedAt && (
              <button
                type="button"
                onClick={() => {
                  void revokeGrant(grant.id, 'revoked from UI').then(refresh);
                }}
              >
                Revoke
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
