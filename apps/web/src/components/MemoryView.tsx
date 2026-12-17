import { useState } from 'react';
import type { FormEvent, JSX, ReactNode } from 'react';
import type { Claim, ClaimEvidence } from '@alter-ego/shared';
import {
  createClaim,
  decideClaim,
  getEvidence,
  getOwner,
  listClaims,
  supersedeClaim,
} from '../api/knowledge';
import { Failure, Loading } from '../experts/ExpertTabs';
import { errorText, useLoad } from '../experts/useLoad';
import {
  SOURCE,
  earlierValues,
  factField,
  factLabel,
  factValue,
  isOver,
  matches,
  sortMemory,
  typeFor,
} from './memoryText';

const SEARCH_FROM = 8;

/** Does one change and loads the facts again; `true` when it worked. */
type Run = (change: () => Promise<unknown>) => Promise<boolean>;

/** What the clone knows about the owner, and the place to correct it. */
export function MemoryView(): JSX.Element {
  const { result, reload, set } = useLoad(listClaims, 'memory');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  if (result.state === 'loading') return <Loading what="facts" />;
  if (result.state === 'error') return <Failure message={result.message} onRetry={reload} />;

  const run: Run = async (change) => {
    setBusy(true);
    try {
      await change();
      set(await listClaims());
      setProblem(null);
      return true;
    } catch (error) {
      setProblem(errorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const all = result.data;
  const today = new Date().toISOString().slice(0, 10);
  const { toCheck, known, past } = sortMemory(all, today);
  const shown = known.filter((claim) => matches(claim, search));
  const withdraw = (claim: Claim): void => void run(() => decideClaim(claim.id, 'withdrawn'));
  const accept = (claim: Claim): void => void run(() => decideClaim(claim.id, 'accepted'));

  return (
    <div className="view">
      {problem === null ? null : (
        <div className="error-block" role="alert">
          <h3>That did not work.</h3>
          <p>{problem}</p>
        </div>
      )}

      {toCheck.length === 0 ? null : (
        <section className="panel facts" aria-labelledby="memory-check">
          <h2 id="memory-check">Is this right?</h2>
          <p className="muted">Your clone uses these only after you say yes.</p>
          <ul className="list">
            {toCheck.map((claim) => (
              <Fact key={claim.id} claim={claim} all={all} run={run} busy={busy}>
                <Action label="Yes, right" primary busy={busy} onClick={() => accept(claim)} />
                <Action label="No, forget it" busy={busy} onClick={() => withdraw(claim)} />
              </Fact>
            ))}
          </ul>
        </section>
      )}

      <section className="panel facts" aria-labelledby="memory-known">
        <h2 id="memory-known">What your clone knows</h2>
        <AddFact known={known} run={run} busy={busy} />
        {known.length < SEARCH_FROM ? null : (
          <input
            type="search"
            aria-label="Search facts"
            placeholder="Search facts"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {shown.length === 0 ? (
          <p className="empty">
            {known.length === 0
              ? 'Nothing yet. Add a fact here, or just tell your clone on Home.'
              : 'No fact matches your search.'}
          </p>
        ) : (
          <ul className="list">
            {shown.map((claim) => (
              <Fact key={claim.id} claim={claim} all={all} run={run} busy={busy}>
                <Action label="Forget" busy={busy} onClick={() => withdraw(claim)} />
              </Fact>
            ))}
          </ul>
        )}
      </section>

      {past.length === 0 ? null : (
        <details className="panel facts">
          <summary>Forgotten or no longer valid ({past.length})</summary>
          <ul className="list">
            {past.map((claim) => (
              <Fact key={claim.id} claim={claim} all={all} run={run} busy={busy}>
                {isOver(claim, today) ? null : (
                  <Action label="Use again" busy={busy} onClick={() => accept(claim)} />
                )}
              </Fact>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Action(props: {
  label: string;
  busy: boolean;
  primary?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className={props.primary ? 'btn primary' : 'btn'}
      disabled={props.busy}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

interface FactProps {
  claim: Claim;
  all: readonly Claim[];
  run: Run;
  busy: boolean;
  /** The buttons beside Change. */
  children: ReactNode;
}

function Fact({ claim, all, run, busy, children }: FactProps): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null);
  const [sources, setSources] = useState<ClaimEvidence[] | null>(null);
  const label = factLabel(claim.field);
  const earlier = earlierValues(claim, all);
  const id = `fact-${claim.id}`;

  const save = (e: FormEvent): void => {
    e.preventDefault();
    const value = (draft ?? '').trim();
    if (value === '' || value === factValue(claim)) {
      setDraft(null);
      return;
    }
    void run(() =>
      supersedeClaim(claim.id, {
        value,
        valueType: typeFor(claim.valueType, value),
        sourceKind: 'owner_stated',
      }),
    );
  };

  return (
    <li className="list-row fact">
      <div className="fact-text">
        <span className="row-sub">{label}</span>
        {draft === null ? (
          <span className="row-title">{factValue(claim)}</span>
        ) : (
          <form className="inline-form" onSubmit={save}>
            <input
              id={id}
              type="text"
              aria-label={label}
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="btn primary" disabled={busy}>
              Save
            </button>
            <button type="button" className="btn" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </form>
        )}
        <span className="row-sub">
          {SOURCE[claim.sourceKind]} · {new Date(claim.recordedAt).toLocaleDateString()}
          {claim.validTo === null ? '' : ` · valid until ${claim.validTo}`}
        </span>
        {earlier.length === 0 ? null : (
          <details>
            <summary className="row-sub">Before</summary>
            <ul className="fact-before">
              {earlier.map((c) => (
                <li key={c.id} className="row-sub">
                  {factValue(c)}
                </li>
              ))}
            </ul>
          </details>
        )}
        {sources === null ? null : <Sources items={sources} />}
      </div>
      {draft === null ? (
        <div className="fact-actions" role="group" aria-label={label}>
          {children}
          <Action label="Change" busy={busy} onClick={() => setDraft(factValue(claim))} />
          {claim.sourceKind === 'owner_stated' || sources !== null ? null : (
            <Action
              label="Where from?"
              busy={busy}
              onClick={() => void run(async () => setSources(await getEvidence(claim.id)))}
            />
          )}
        </div>
      ) : null}
    </li>
  );
}

function Sources({ items }: { items: readonly ClaimEvidence[] }): JSX.Element {
  const passages = items.flatMap((item) => item.passage ?? []);
  if (passages.length === 0) return <span className="row-sub">No document was kept with it.</span>;
  return (
    <>
      {passages.map((passage) => (
        <span key={passage.passageId} className="row-sub">
          {passage.relativePath}
          {passage.pageNo === null ? '' : `, page ${passage.pageNo}`}: “{passage.text.slice(0, 200)}
          ”
        </span>
      ))}
    </>
  );
}

/** What the owner says counts at once. A fact that is there already gets the new value. */
function AddFact(props: { known: readonly Claim[]; run: Run; busy: boolean }): JSX.Element {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const field = factField(label);
  const same = props.known.find((claim) => claim.field === field);

  const close = (): void => {
    setOpen(false);
    setLabel('');
    setValue('');
  };
  const add = async (): Promise<void> => {
    const text = value.trim();
    if (same) {
      const valueType = typeFor(same.valueType, text);
      await supersedeClaim(same.id, { value: text, valueType, sourceKind: 'owner_stated' });
      return;
    }
    const owner = await getOwner();
    const claim = await createClaim({
      subjectEntityId: owner.id,
      field,
      valueType: 'text',
      value: text,
      sourceKind: 'owner_stated',
    });
    await decideClaim(claim.id, 'accepted');
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (field === '' || value.trim() === '') return;
    void props.run(add).then((worked) => {
      if (worked) close();
    });
  };

  if (!open) {
    return (
      <div className="toolbar">
        <button type="button" className="btn primary" onClick={() => setOpen(true)}>
          Add a fact
        </button>
      </div>
    );
  }
  return (
    <form className="form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="memory-label">What is it about?</label>
        <input
          id="memory-label"
          type="text"
          placeholder="For example: Notice period"
          value={label}
          autoFocus
          required
          onChange={(e) => setLabel(e.target.value)}
        />
        {same ? (
          <span className="hint">Now it says “{factValue(same)}”. Saving replaces that.</span>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="memory-value">What should your clone know?</label>
        <input
          id="memory-value"
          type="text"
          placeholder="For example: 2 months"
          value={value}
          required
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      <div className="toolbar">
        <button type="submit" className="btn primary" disabled={props.busy}>
          {same ? 'Replace' : 'Save'}
        </button>
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
