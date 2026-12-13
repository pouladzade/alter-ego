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

  const refresh = useCallback(async () => {
    try {
      const [g, c, d] = await Promise.all([listGoals(), listCases(), listDrafts()]);
      setGoals(g);
      setCases(c);
      setDrafts(d);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <section>
      {error && <p className="error">{error}</p>}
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
    <div className="panel">
      <h3>Goals</h3>
      <form className="claim-form" onSubmit={(e) => void onCreate(e)}>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="job_search">job_search</option>
          <option value="email">email</option>
        </select>
        <input
          placeholder="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <button type="submit">Add goal</button>
      </form>
      <ul className="grant-list">
        {goals.map((goal) => (
          <li key={goal.id}>
            <strong>{goal.title}</strong>{' '}
            <span className={`review-state ${goal.state}`}>{goal.state}</span>
            <div className="actions">
              {goal.state === 'active' && (
                <button type="button" onClick={() => void onState(goal.id, 'paused')}>
                  pause
                </button>
              )}
              {goal.state === 'paused' && (
                <button type="button" onClick={() => void onState(goal.id, 'active')}>
                  resume
                </button>
              )}
              {(goal.state === 'active' || goal.state === 'paused') && (
                <>
                  <button type="button" onClick={() => void onState(goal.id, 'completed')}>
                    complete
                  </button>
                  <button type="button" onClick={() => void onState(goal.id, 'abandoned')}>
                    stop
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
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
    <div className="panel">
      <h3>Cases</h3>
      <form className="claim-form" onSubmit={(e) => void onCreate(e)}>
        <select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
          <option value="">(no goal)</option>
          {goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title}
            </option>
          ))}
        </select>
        <select value={domain} onChange={(e) => setDomain(e.target.value)}>
          <option value="jobs">jobs</option>
          <option value="email">email</option>
        </select>
        <input
          placeholder={domain === 'jobs' ? 'role' : 'subject'}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          required
        />
        <input
          placeholder={domain === 'jobs' ? 'location' : 'context'}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        <button type="submit">Open case</button>
      </form>
      <ul className="grant-list">
        {cases.map((caseRecord) => (
          <li key={caseRecord.id}>
            <strong>
              {caseRecord.domain} v{caseRecord.schemaVersion}
            </strong>{' '}
            <span className={`review-state ${caseRecord.state}`}>{caseRecord.state}</span>
            <span className="muted">
              {' '}
              {String(
                (caseRecord.payload as { role?: string; subject?: string }).role ??
                  (caseRecord.payload as { subject?: string }).subject ??
                  '',
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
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
    <div className="panel">
      <h3>Drafts</h3>
      <form className="claim-form" onSubmit={(e) => void onCompose(e)}>
        <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
          <option value="">select case</option>
          {cases.map((caseRecord) => (
            <option key={caseRecord.id} value={caseRecord.id}>
              {caseRecord.domain} — {caseRecord.state}
            </option>
          ))}
        </select>
        <input
          placeholder="subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          required
        />
        <input
          placeholder="recipient"
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          required
        />
        <input
          placeholder="target"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          required
        />
        <textarea
          placeholder="body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
          rows={3}
        />
        <button type="submit" disabled={!caseId}>
          Compose draft
        </button>
      </form>
      <ul className="grant-list">
        {drafts.map((draft) => (
          <li key={draft.id} className={draft.status === 'superseded' ? 'revoked' : ''}>
            <div>
              <strong>
                {draft.kind} v{draft.revision}
              </strong>{' '}
              <span className={`review-state ${draft.status}`}>{draft.status}</span>
              {draft.stale && <span className="denied"> · stale assumptions</span>}
            </div>
            <div className="muted">
              {draft.subject} → {draft.recipient} ({draft.target})
            </div>
            {draft.status === 'editing' && (
              <div className="actions">
                <button type="button" onClick={() => void onSubmit(draft.id)}>
                  submit for approval
                </button>
                <button type="button" onClick={() => void onRevise(draft.id)}>
                  revise
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
