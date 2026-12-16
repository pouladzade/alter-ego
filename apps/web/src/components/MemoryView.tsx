import { useCallback, useEffect, useState } from 'react';
import type { Claim, ClaimEvidence, Entity, ValueType } from '@alter-ego/shared';
import {
  createClaim,
  decideClaim,
  getEvidence,
  getOwner,
  listClaims,
  supersedeClaim,
} from '../api/knowledge';

const VALUE_TYPES: readonly ValueType[] = [
  'text',
  'integer',
  'decimal',
  'date',
  'boolean',
  'money',
  'reference',
];

function reviewChip(state: string): string {
  if (state === 'accepted') return 'success';
  if (state === 'proposed') return 'warning';
  if (state === 'disputed') return 'danger';
  return 'neutral';
}

export function MemoryView() {
  const [owner, setOwner] = useState<Entity | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [field, setField] = useState('');
  const [valueType, setValueType] = useState<ValueType>('text');
  const [value, setValue] = useState('');

  const [evidenceFor, setEvidenceFor] = useState<Claim | null>(null);
  const [evidence, setEvidence] = useState<ClaimEvidence[]>([]);

  const refresh = useCallback(async () => {
    try {
      const [ownerResult, claimsResult] = await Promise.all([getOwner(), listClaims()]);
      setOwner(ownerResult);
      setClaims(claimsResult);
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

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!owner) return;
    try {
      await createClaim({
        subjectEntityId: owner.id,
        field,
        valueType,
        value,
        sourceKind: 'owner_stated',
      });
      setField('');
      setValue('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onDecide(id: string, decision: 'accepted' | 'disputed' | 'withdrawn') {
    try {
      await decideClaim(id, decision);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSupersede(id: string) {
    const next = window.prompt('New value:');
    if (next === null || owner === null) return;
    try {
      await supersedeClaim(id, { value: next, valueType: 'text', sourceKind: 'owner_stated' });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onViewEvidence(claim: Claim) {
    try {
      setEvidenceFor(claim);
      setEvidence(await getEvidence(claim.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="view">
      {error && (
        <div className="error-block" role="alert">
          <h3>Facts could not be loaded. Try again.</h3>
          <p>{error}</p>
        </div>
      )}

      <section className="panel">
        <div className="panel-heading">
          <h2>Add fact</h2>
        </div>
        <form className="form" onSubmit={(e) => void onCreate(e)}>
          <div className="field">
            <label htmlFor="memory-field">Field</label>
            <input
              id="memory-field"
              placeholder="e.g. notice_period"
              value={field}
              onChange={(e) => setField(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="memory-value-type">Value type</label>
            <select
              id="memory-value-type"
              value={valueType}
              onChange={(e) => setValueType(e.target.value as ValueType)}
            >
              {VALUE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="memory-value">Value</label>
            <input
              id="memory-value"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </div>
          <div>
            <button type="submit" className="btn primary">
              Add fact
            </button>
          </div>
        </form>
      </section>

      {!loaded ? (
        <p className="notice">Loading memory.</p>
      ) : claims.length === 0 ? (
        <p className="empty">No facts recorded.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Field</th>
              <th>Value</th>
              <th>Review state</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => (
              <tr key={claim.id}>
                <td data-label="Field">
                  <span className="row-title">{claim.field}</span>
                </td>
                <td data-label="Value">{claim.value}</td>
                <td data-label="Review state">
                  <span className={`chip ${reviewChip(claim.reviewState)}`}>
                    {claim.reviewState}
                  </span>
                </td>
                <td data-label="Actions">
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onDecide(claim.id, 'accepted')}
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onDecide(claim.id, 'disputed')}
                    >
                      Dispute
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onSupersede(claim.id)}
                    >
                      Correct
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onViewEvidence(claim)}
                    >
                      Evidence
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {evidenceFor && (
        <section className="panel">
          <div className="panel-heading">
            <h2>Evidence for {evidenceFor.field}</h2>
            <button type="button" className="btn" onClick={() => setEvidenceFor(null)}>
              Close
            </button>
          </div>
          {evidence.length === 0 ? (
            <p className="notice">No evidence linked.</p>
          ) : (
            <ul className="list">
              {evidence.map((item) => (
                <li key={item.evidenceItemId} className="list-row">
                  <span className="row-sub">{item.role}</span>
                  {item.passage ? (
                    <span className="row-sub">
                      {item.passage.relativePath} v{item.passage.versionNo} p{item.passage.pageNo}:
                      “{item.passage.text.slice(0, 120)}”
                    </span>
                  ) : (
                    <span className="row-sub">owner statement</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}
