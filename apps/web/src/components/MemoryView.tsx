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

export function MemoryView() {
  const [owner, setOwner] = useState<Entity | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [error, setError] = useState<string | null>(null);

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
    <section>
      {error && <p className="error">{error}</p>}

      <form onSubmit={(e) => void onCreate(e)} className="claim-form">
        <input
          placeholder="field (e.g. notice_period)"
          value={field}
          onChange={(e) => setField(e.target.value)}
          required
        />
        <select value={valueType} onChange={(e) => setValueType(e.target.value as ValueType)}>
          {VALUE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          placeholder="value"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
        />
        <button type="submit">Add claim</button>
      </form>

      <ul className="claim-list">
        {claims.map((claim) => (
          <li key={claim.id} className="claim-item">
            <span>
              <strong>{claim.field}</strong> = {claim.value}{' '}
              <span className={`review-state ${claim.reviewState}`}>{claim.reviewState}</span>
            </span>
            <div className="claim-actions">
              <button type="button" onClick={() => void onDecide(claim.id, 'accepted')}>
                accept
              </button>
              <button type="button" onClick={() => void onDecide(claim.id, 'disputed')}>
                dispute
              </button>
              <button type="button" onClick={() => void onSupersede(claim.id)}>
                correct
              </button>
              <button type="button" onClick={() => void onViewEvidence(claim)}>
                evidence
              </button>
            </div>
          </li>
        ))}
      </ul>

      {evidenceFor && (
        <section className="evidence-panel">
          <h3>Evidence for {evidenceFor.field}</h3>
          {evidence.length === 0 ? (
            <p className="muted">No evidence linked.</p>
          ) : (
            <ul>
              {evidence.map((item) => (
                <li key={item.evidenceItemId}>
                  <em>{item.role}</em>
                  {item.passage ? (
                    <span>
                      {' '}
                      — {item.passage.relativePath} v{item.passage.versionNo} p{item.passage.pageNo}
                      : “{item.passage.text.slice(0, 120)}”
                    </span>
                  ) : (
                    <span> — owner statement</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => setEvidenceFor(null)}>
            close
          </button>
        </section>
      )}
    </section>
  );
}
