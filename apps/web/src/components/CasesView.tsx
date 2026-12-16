import { useCallback, useEffect, useState } from 'react';
import type { Case, Draft, Goal } from '@alter-ego/shared';
import {
  createCase,
  createDraft,
  createGoal,
  listCases,
  listDrafts,
  listGoals,
  reviseDraft,
  setGoalState,
  submitDraft,
} from '../api/domains';

function statusChip(state: string): string {
  if (state === 'active' || state === 'completed' || state === 'approved') return 'success';
  if (state === 'submitted' || state === 'pending') return 'warning';
  if (state === 'rejected') return 'danger';
  if (state === 'abandoned' || state === 'superseded') return 'cancelled';
  return 'neutral';
}

/**
 * Goals, domain cases, and durable drafts. The owner composes job/email drafts
 * here, revises them (each revision requires a fresh approval), and submits the
 * exact payload to the approval queue.
 */
export function CasesView() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [cases, setCases] = useState<Case[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [g, c, d] = await Promise.all([listGoals(), listCases(), listDrafts()]);
      setGoals(g);
      setCases(c);
      setDrafts(d);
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

  return (
    <section className="view">
      {error && (
        <div className="error-block" role="alert">
          <h3>Case records could not be loaded.</h3>
          <p>{error}</p>
        </div>
      )}
      {!loaded && <p className="notice">Loading cases.</p>}
      <GoalPanel goals={goals} onChanged={() => void refresh()} />
      <CasePanel goals={goals} cases={cases} onChanged={() => void refresh()} />
      <DraftPanel cases={cases} drafts={drafts} onChanged={() => void refresh()} />
    </section>
  );
}

function GoalPanel({ goals, onChanged }: { goals: Goal[]; onChanged: () => void }) {
  const [kind, setKind] = useState('job_search');
  const [title, setTitle] = useState('');

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await createGoal({ kind: kind as 'job_search' | 'email', title });
      setTitle('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onState(id: string, state: 'paused' | 'completed' | 'abandoned' | 'active') {
    try {
      await setGoalState(id, state);
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Goals</h2>
      </div>
      <form className="form" onSubmit={(e) => void onCreate(e)}>
        <div className="field">
          <label htmlFor="goal-kind">Kind</label>
          <select id="goal-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="job_search">job_search</option>
            <option value="email">email</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="goal-title">Title</label>
          <input
            id="goal-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div>
          <button type="submit" className="btn primary">
            Add goal
          </button>
        </div>
      </form>
      {goals.length === 0 ? (
        <p className="empty">No goals yet.</p>
      ) : (
        <ul className="list">
          {goals.map((goal) => (
            <li key={goal.id} className="list-row">
              <span className="row-title">{goal.title}</span>
              <span className={`chip ${statusChip(goal.state)}`}>{goal.state}</span>
              <div className="row-actions">
                {goal.state === 'active' && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void onState(goal.id, 'paused')}
                  >
                    Pause
                  </button>
                )}
                {goal.state === 'paused' && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void onState(goal.id, 'active')}
                  >
                    Resume
                  </button>
                )}
                {(goal.state === 'active' || goal.state === 'paused') && (
                  <>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onState(goal.id, 'completed')}
                    >
                      Complete
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void onState(goal.id, 'abandoned')}
                    >
                      Stop
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CasePanel({
  goals,
  cases,
  onChanged,
}: {
  goals: Goal[];
  cases: Case[];
  onChanged: () => void;
}) {
  const [goalId, setGoalId] = useState('');
  const [domain, setDomain] = useState('jobs');
  const [role, setRole] = useState('');
  const [location, setLocation] = useState('');

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = domain === 'jobs' ? { role, location } : { subject: role, context: location };
      await createCase({ goalId: goalId || null, domain: domain as 'jobs' | 'email', payload });
      setRole('');
      setLocation('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Cases</h2>
      </div>
      <form className="form" onSubmit={(e) => void onCreate(e)}>
        <div className="field">
          <label htmlFor="case-goal">Goal</label>
          <select id="case-goal" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
            <option value="">(no goal)</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="case-domain">Domain</label>
          <select id="case-domain" value={domain} onChange={(e) => setDomain(e.target.value)}>
            <option value="jobs">jobs</option>
            <option value="email">email</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="case-role">{domain === 'jobs' ? 'Role' : 'Subject'}</label>
          <input id="case-role" value={role} onChange={(e) => setRole(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="case-location">{domain === 'jobs' ? 'Location' : 'Context'}</label>
          <input
            id="case-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </div>
        <div>
          <button type="submit" className="btn primary">
            Open case
          </button>
        </div>
      </form>
      {cases.length === 0 ? (
        <p className="empty">No cases yet.</p>
      ) : (
        <ul className="list">
          {cases.map((caseRecord) => (
            <li key={caseRecord.id} className="list-row">
              <span className="row-title">
                {caseRecord.domain} v{caseRecord.schemaVersion}
              </span>
              <span className={`chip ${statusChip(caseRecord.state)}`}>{caseRecord.state}</span>
              <span className="row-sub">
                {String(
                  (caseRecord.payload as { role?: string; subject?: string }).role ??
                    (caseRecord.payload as { subject?: string }).subject ??
                    '',
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DraftPanel({
  cases,
  drafts,
  onChanged,
}: {
  cases: Case[];
  drafts: Draft[];
  onChanged: () => void;
}) {
  const [caseId, setCaseId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [recipient, setRecipient] = useState('');
  const [target, setTarget] = useState('');

  async function onCompose(e: React.FormEvent) {
    e.preventDefault();
    try {
      const caseRecord = cases.find((c) => c.id === caseId);
      const kind = caseRecord?.domain === 'jobs' ? 'job_application' : 'email_reply';
      await createDraft(caseId, { kind, subject, body, recipient, target });
      setSubject('');
      setBody('');
      setRecipient('');
      setTarget('');
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSubmit(id: string) {
    try {
      await submitDraft(id);
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  async function onRevise(id: string) {
    const draft = drafts.find((d) => d.id === id);
    if (!draft) return;
    const nextSubject = window.prompt('Subject:', draft.subject);
    if (nextSubject === null) return;
    const nextBody = window.prompt('Body:', draft.body);
    if (nextBody === null) return;
    try {
      await reviseDraft(id, {
        subject: nextSubject,
        body: nextBody,
        recipient: draft.recipient,
        target: draft.target,
      });
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Drafts</h2>
      </div>
      <form className="form" onSubmit={(e) => void onCompose(e)}>
        <div className="field">
          <label htmlFor="draft-case">Case</label>
          <select id="draft-case" value={caseId} onChange={(e) => setCaseId(e.target.value)}>
            <option value="">select case</option>
            {cases.map((caseRecord) => (
              <option key={caseRecord.id} value={caseRecord.id}>
                {caseRecord.domain} — {caseRecord.state}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="draft-subject">Subject</label>
          <input
            id="draft-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="draft-recipient">Recipient</label>
          <input
            id="draft-recipient"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="draft-target">Target</label>
          <input
            id="draft-target"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="draft-body">Body</label>
          <textarea
            id="draft-body"
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            required
          />
        </div>
        <div>
          <button type="submit" className="btn primary" disabled={!caseId}>
            Compose draft
          </button>
        </div>
      </form>
      {drafts.length === 0 ? (
        <p className="empty">No drafts yet.</p>
      ) : (
        <ul className="list">
          {drafts.map((draft) => (
            <li key={draft.id} className="list-row">
              <span className="row-title">
                {draft.kind} v{draft.revision}
              </span>
              <span className={`chip ${statusChip(draft.status)}`}>{draft.status}</span>
              {draft.stale && <span className="chip warning">stale assumptions</span>}
              <span className="row-sub">
                {draft.subject} → {draft.recipient} ({draft.target})
              </span>
              {draft.status === 'editing' && (
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => void onSubmit(draft.id)}
                  >
                    Submit for approval
                  </button>
                  <button type="button" className="btn" onClick={() => void onRevise(draft.id)}>
                    Revise
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
