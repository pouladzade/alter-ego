import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  AgentSettings,
  AgentTask,
  AgentTaskKind,
  CreateAgentTaskInput,
} from '@alter-ego/shared';
import { SUBMISSION_KINDS } from '@alter-ego/shared';
import {
  cancelAgentTask,
  createAgentTask,
  fetchAgentSettings,
  fetchAgentTasks,
  fetchRunner,
  importAgentProfile,
  startRunner,
  stopRunner,
  updateAgentSettings,
} from '../api/agent';
import type { RunnerStatus } from '../api/agent';
import { AgentLive } from './AgentLive';
import './agent.css';

const POLL_MS = 3000;

const KIND_LABEL: Record<AgentTaskKind, { code: string; name: string }> = {
  linkedin_apply: { code: 'APPLY', name: 'LinkedIn application' },
  linkedin_search: { code: 'SEARCH', name: 'LinkedIn search' },
  gmail_send: { code: 'MAIL OUT', name: 'Send email' },
  gmail_read: { code: 'MAIL IN', name: 'Read email' },
};

function utcDayStart(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/** When a submission task counts against the limits: finish time, or start while running. */
function countedAt(task: AgentTask): number | null {
  if (!SUBMISSION_KINDS.includes(task.kind)) return null;
  if (task.status !== 'running' && task.status !== 'succeeded') return null;
  const at = task.finishedAt ?? task.startedAt;
  return at ? Date.parse(at) : null;
}

function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function headline(task: AgentTask): string {
  const p = task.payload as Record<string, string | number | boolean | undefined>;
  switch (task.kind) {
    case 'linkedin_apply': {
      const title = [p.title, p.company].filter(Boolean).join(' · ');
      return title || String(p.jobUrl ?? '');
    }
    case 'linkedin_search':
      return `${String(p.keywords ?? '')}${p.location ? ` — ${String(p.location)}` : ''}`;
    case 'gmail_send':
      return `${String(p.to ?? '')} — ${String(p.subject ?? '')}`;
    case 'gmail_read':
      return String(p.query ?? '');
  }
}

function relative(iso: string | null, now: number): string {
  if (!iso) return '';
  const secs = Math.round((now - Date.parse(iso)) / 1000);
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

function parseAnswers(text: string): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const at = line.indexOf('=');
    if (at < 1) continue;
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    if (key && value) answers[key] = value;
  }
  return answers;
}

export function AgentView() {
  const [tasks, setTasks] = useState<AgentTask[] | null>(null);
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [runner, setRunner] = useState<RunnerStatus>({ state: 'idle', taskId: null });
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    try {
      const [t, s, r] = await Promise.all([fetchAgentTasks(), fetchAgentSettings(), fetchRunner()]);
      setTasks(t);
      setSettings(s);
      setRunner(r);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [refresh]);

  const act = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await work();
        setError(null);
        await refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [refresh],
  );

  const view = useMemo(() => {
    const list = tasks ?? [];
    const dayStart = utcDayStart(new Date(now));
    const counted = list
      .map(countedAt)
      .filter((t): t is number => t !== null)
      .sort((a, b) => b - a);
    return {
      running: list.filter((t) => t.status === 'running'),
      queued: list.filter((t) => t.status === 'queued').reverse(),
      finished: list.filter((t) => ['succeeded', 'failed', 'cancelled'].includes(t.status)),
      usedToday: counted.filter((t) => t >= dayStart).length,
      lastSubmission: counted[0] ?? null,
    };
  }, [tasks, now]);

  if (!settings || !tasks) {
    return (
      <div className="ag">
        <p className="ag-muted">{error ?? 'Loading the board…'}</p>
      </div>
    );
  }

  const paceLeft =
    view.lastSubmission === null ? 0 : settings.pacingSeconds - (now - view.lastSubmission) / 1000;
  const capReached = view.usedToday >= settings.dailyCap;

  return (
    <div className="ag">
      <header className="ag-top">
        <div>
          <p className="ag-eyebrow">Browser agent</p>
          <h1 className="ag-title">Agent board</h1>
        </div>
        <MasterSwitch
          settings={settings}
          onToggle={() => void act(() => updateAgentSettings({ paused: !settings.paused }))}
        />
      </header>

      {settings.paused && settings.pausedReason && (
        <p className="ag-banner" role="status">
          <strong>Stopped.</strong> {settings.pausedReason}
        </p>
      )}
      {error && (
        <p className="ag-banner ag-banner-error" role="alert">
          {error}
        </p>
      )}

      <div className="ag-grid">
        <div className="ag-col">
          <Bay
            running={view.running}
            now={now}
            paused={settings.paused}
            runner={runner}
            queued={view.queued.length}
            onStart={() => void act(startRunner)}
            onStop={() => void act(stopRunner)}
          />
          <AgentLive />
          <Rack
            title="Queue"
            empty="Nothing waiting. Add a job link or an email on the right."
            tasks={view.queued}
            now={now}
            onCancel={(id) => void act(() => cancelAgentTask(id))}
          />
          <Rack
            title="Finished"
            empty="Finished tasks appear here."
            tasks={view.finished.slice(0, 30)}
            now={now}
          />
        </div>

        <aside className="ag-col ag-side">
          <Capacity
            settings={settings}
            used={view.usedToday}
            paceLeft={paceLeft}
            capReached={capReached}
          />
          <AddTask onCreate={(input) => act(() => createAgentTask(input))} />
          <Profile
            settings={settings}
            onSave={(patch) => act(() => updateAgentSettings(patch))}
            onChanged={() => void refresh()}
          />
          <Limits settings={settings} onSave={(patch) => act(() => updateAgentSettings(patch))} />
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------ master switch ------------------------------ */

function MasterSwitch({ settings, onToggle }: { settings: AgentSettings; onToggle: () => void }) {
  const on = !settings.paused;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`ag-switch ${on ? 'is-on' : 'is-off'}`}
      onClick={onToggle}
    >
      <span className="ag-switch-label">{on ? 'Autopilot on' : 'Paused'}</span>
      <span className="ag-switch-track" aria-hidden="true">
        <span className="ag-switch-knob" />
      </span>
      <span className="ag-switch-hint">{on ? 'Click to stop' : 'Click to resume'}</span>
    </button>
  );
}

/* --------------------------------- capacity -------------------------------- */

function Capacity({
  settings,
  used,
  paceLeft,
  capReached,
}: {
  settings: AgentSettings;
  used: number;
  paceLeft: number;
  capReached: boolean;
}) {
  const SLOT_LIMIT = 40;
  const slots = Math.min(settings.dailyCap, SLOT_LIMIT);
  const status = capReached
    ? 'Daily limit reached'
    : paceLeft > 0
      ? `Next submission in ${clock(paceLeft)}`
      : 'Ready for the next submission';
  return (
    <section className="ag-card" aria-label="Today's capacity">
      <h2 className="ag-h">Today</h2>
      <p className="ag-big">
        <span className="ag-num">{used}</span>
        <span className="ag-of"> of {settings.dailyCap}</span>
      </p>
      <p className="ag-muted">applications and emails sent (resets at 00:00 UTC)</p>
      <div className="ag-slots" role="img" aria-label={`${used} of ${settings.dailyCap} used`}>
        {Array.from({ length: slots }, (_, i) => (
          <span key={i} className={i < used ? 'ag-slot is-used' : 'ag-slot'} />
        ))}
      </div>
      <p className={`ag-pace ${capReached ? 'is-stop' : paceLeft > 0 ? 'is-wait' : 'is-go'}`}>
        {status}
      </p>
    </section>
  );
}

/* ----------------------------------- strips -------------------------------- */

function Bay({
  running,
  now,
  paused,
  runner,
  queued,
  onStart,
  onStop,
}: {
  running: AgentTask[];
  now: number;
  paused: boolean;
  runner: RunnerStatus;
  queued: number;
  onStart: () => void;
  onStop: () => void;
}) {
  const active = runner.state !== 'idle';
  const idleText = paused
    ? 'Autopilot is off. Turn it on, then press Start.'
    : queued === 0
      ? 'The agent is idle. Add a task, then press Start.'
      : 'The agent is idle. Press Start to work through the queue.';
  return (
    <section className="ag-bay" aria-label="Working now">
      <div className="ag-bay-head">
        <h2 className="ag-h">Working now</h2>
        {active ? (
          <button
            type="button"
            className="ag-run ag-run-stop"
            onClick={onStop}
            disabled={runner.state === 'stopping'}
          >
            {runner.state === 'stopping' ? 'Stopping…' : 'Stop'}
          </button>
        ) : (
          <button
            type="button"
            className="ag-run"
            onClick={onStart}
            disabled={paused || queued === 0}
          >
            Start
          </button>
        )}
      </div>
      {running.length === 0 ? (
        <p className="ag-idle">{active ? 'Starting the next task…' : idleText}</p>
      ) : (
        running.map((t) => <Strip key={t.id} task={t} now={now} />)
      )}
    </section>
  );
}

function Rack({
  title,
  empty,
  tasks,
  now,
  onCancel,
}: {
  title: string;
  empty: string;
  tasks: AgentTask[];
  now: number;
  onCancel?: (id: string) => void;
}) {
  return (
    <section className="ag-rack" aria-label={title}>
      <h2 className="ag-h">
        {title} <span className="ag-count">{tasks.length}</span>
      </h2>
      {tasks.length === 0 ? (
        <p className="ag-empty">{empty}</p>
      ) : (
        <ul className="ag-list">
          {tasks.map((t) => (
            <li key={t.id}>
              <Strip task={t} now={now} onCancel={onCancel} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Strip({
  task,
  now,
  onCancel,
}: {
  task: AgentTask;
  now: number;
  onCancel?: ((id: string) => void) | undefined;
}) {
  const label = KIND_LABEL[task.kind];
  const when = task.finishedAt ?? task.startedAt ?? task.createdAt;
  const detail =
    task.error ?? (task.result && Object.keys(task.result).length > 0 ? task.result : null);
  return (
    <article className={`ag-strip st-${task.status} k-${task.kind}`}>
      <span className="ag-code" title={label.name}>
        {label.code}
      </span>
      <div className="ag-strip-main">
        <p className="ag-strip-title">{headline(task)}</p>
        <p className="ag-strip-meta">
          <span className={`ag-lamp st-${task.status}`} aria-hidden="true" />
          {task.status} · {relative(when, now)}
        </p>
        {detail !== null && (
          <details className="ag-detail">
            <summary>{task.error ? 'Why it failed' : 'Result'}</summary>
            <pre>{typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2)}</pre>
          </details>
        )}
      </div>
      {onCancel && task.status === 'queued' && (
        <button type="button" className="ag-ghost" onClick={() => onCancel(task.id)}>
          Cancel
        </button>
      )}
    </article>
  );
}

/* --------------------------------- add task -------------------------------- */

type Draft = 'linkedin_apply' | 'gmail_send' | 'linkedin_search' | 'gmail_read';

const DRAFTS: ReadonlyArray<{ id: Draft; label: string }> = [
  { id: 'linkedin_apply', label: 'Apply' },
  { id: 'gmail_send', label: 'Email' },
  { id: 'linkedin_search', label: 'Search jobs' },
  { id: 'gmail_read', label: 'Read mail' },
];

function AddTask({ onCreate }: { onCreate: (input: CreateAgentTaskInput) => Promise<void> }) {
  const [kind, setKind] = useState<Draft>('linkedin_apply');
  const [f, setF] = useState({
    jobUrl: '',
    answers: '',
    to: '',
    subject: '',
    body: '',
    keywords: '',
    location: '',
    easy: true,
    query: '',
  });
  const set = (patch: Partial<typeof f>) => setF((prev) => ({ ...prev, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let input: CreateAgentTaskInput;
    switch (kind) {
      case 'linkedin_apply':
        input = {
          kind,
          payload: { jobUrl: f.jobUrl.trim(), answers: parseAnswers(f.answers) },
        };
        break;
      case 'gmail_send':
        input = {
          kind,
          payload: { to: f.to.trim(), subject: f.subject.trim(), body: f.body },
        };
        break;
      case 'linkedin_search':
        input = {
          kind,
          payload: {
            keywords: f.keywords.trim(),
            location: f.location.trim(),
            easyApplyOnly: f.easy,
          },
        };
        break;
      case 'gmail_read':
        input = { kind, payload: { query: f.query.trim(), maxResults: 10 } };
        break;
    }
    await onCreate(input);
    setF((prev) => ({ ...prev, jobUrl: '', subject: '', body: '', keywords: '', query: '' }));
  };

  return (
    <section className="ag-card" aria-label="Add a task">
      <h2 className="ag-h">Add to queue</h2>
      <div className="ag-seg" role="tablist" aria-label="Task type">
        {DRAFTS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="tab"
            aria-selected={kind === d.id}
            className={kind === d.id ? 'is-active' : ''}
            onClick={() => setKind(d.id)}
          >
            {d.label}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => void submit(e)} className="ag-form">
        {kind === 'linkedin_apply' && (
          <>
            <label>
              Job link
              <input
                required
                type="url"
                placeholder="https://www.linkedin.com/jobs/view/…"
                value={f.jobUrl}
                onChange={(e) => set({ jobUrl: e.target.value })}
              />
            </label>
            <label>
              Extra answers for this job (optional)
              <textarea
                rows={5}
                placeholder={
                  'work permit = Blue Card\nstart date = within 3 months\nsalary = 100000'
                }
                value={f.answers}
                onChange={(e) => set({ answers: e.target.value })}
              />
              <span className="ag-help">
                One per line, as “question = answer”. These win over your profile. Anything not
                covered is answered from your profile and resume.
              </span>
            </label>
          </>
        )}
        {kind === 'gmail_send' && (
          <>
            <label>
              To
              <input
                required
                type="email"
                value={f.to}
                onChange={(e) => set({ to: e.target.value })}
              />
            </label>
            <label>
              Subject
              <input
                required
                value={f.subject}
                onChange={(e) => set({ subject: e.target.value })}
              />
            </label>
            <label>
              Message
              <textarea
                required
                rows={6}
                value={f.body}
                onChange={(e) => set({ body: e.target.value })}
              />
            </label>
          </>
        )}
        {kind === 'linkedin_search' && (
          <>
            <label>
              Keywords
              <input
                required
                value={f.keywords}
                onChange={(e) => set({ keywords: e.target.value })}
              />
            </label>
            <label>
              Location
              <input value={f.location} onChange={(e) => set({ location: e.target.value })} />
            </label>
            <label className="ag-check">
              <input
                type="checkbox"
                checked={f.easy}
                onChange={(e) => set({ easy: e.target.checked })}
              />
              Easy Apply only
            </label>
          </>
        )}
        {kind === 'gmail_read' && (
          <label>
            Gmail search
            <input
              required
              placeholder="from:ionos newer_than:7d"
              value={f.query}
              onChange={(e) => set({ query: e.target.value })}
            />
          </label>
        )}
        <button type="submit" className="ag-primary">
          Add to queue
        </button>
      </form>
    </section>
  );
}

/* ---------------------------------- limits --------------------------------- */

function Limits({
  settings,
  onSave,
}: {
  settings: AgentSettings;
  onSave: (patch: Partial<AgentSettings>) => Promise<void>;
}) {
  const [v, setV] = useState({
    dailyCap: String(settings.dailyCap),
    pacingSeconds: String(settings.pacingSeconds),
    breakAfter: String(settings.breakAfter),
    breakMinutes: String(settings.breakMinutes),
  });
  const field = (key: keyof typeof v, label: string, unit: string) => (
    <label>
      {label}
      <span className="ag-unit">
        <input
          inputMode="numeric"
          value={v[key]}
          onChange={(e) => setV((p) => ({ ...p, [key]: e.target.value.replace(/\D/g, '') }))}
        />
        {unit}
      </span>
    </label>
  );
  return (
    <section className="ag-card" aria-label="Limits">
      <h2 className="ag-h">Limits</h2>
      <form
        className="ag-form ag-limits"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave({
            dailyCap: Number(v.dailyCap),
            pacingSeconds: Number(v.pacingSeconds),
            breakAfter: Math.max(1, Number(v.breakAfter)),
            breakMinutes: Number(v.breakMinutes),
          });
        }}
      >
        {field('dailyCap', 'Per day', 'max')}
        {field('pacingSeconds', 'Between submissions', 'sec')}
        {field('breakAfter', 'Break after', 'in a row')}
        {field('breakMinutes', 'Break length', 'min')}
        <button type="submit" className="ag-ghost">
          Save limits
        </button>
      </form>
      <p className="ag-help">
        Any site warning or CAPTCHA stops the agent until you resume it here.
      </p>
    </section>
  );
}

function Profile({
  settings,
  onSave,
  onChanged,
}: {
  settings: AgentSettings;
  onSave: (patch: Partial<AgentSettings>) => Promise<void>;
  onChanged: () => void;
}) {
  const [text, setText] = useState(settings.profile);
  const [saved, setSaved] = useState(false);
  const [pasted, setPasted] = useState('');
  const [reading, setReading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const dirty = text !== settings.profile;

  async function fill() {
    setReading(true);
    setImportError(null);
    try {
      const next = await importAgentProfile(pasted);
      setText(next.profile);
      setPasted('');
      setSaved(true);
      onChanged();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setReading(false);
    }
  }
  return (
    <section className="ag-card" aria-label="About you">
      <h2 className="ag-h">About you</h2>
      <div className="ag-form">
        <label>
          Paste anything about you
          <textarea
            rows={4}
            placeholder="Your resume, a LinkedIn About section, an email with your details…"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            disabled={reading}
          />
        </label>
        <button
          type="button"
          className="ag-ghost"
          disabled={reading || pasted.trim().length === 0}
          onClick={() => void fill()}
        >
          {reading ? 'Reading…' : 'Fill my profile'}
        </button>
        {importError && (
          <p className="ag-banner ag-banner-error" role="alert">
            {importError}
          </p>
        )}
      </div>
      <form
        className="ag-form"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave({ profile: text }).then(() => setSaved(true));
        }}
      >
        <label>
          Your standing answers
          <textarea
            rows={7}
            placeholder={
              'work permit = EU Blue Card\nstart date = within 3 months\nlanguages = English fluent, German B1\nsalary = 90000 per year\nlocation = Berlin, hybrid or remote'
            }
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSaved(false);
            }}
          />
          <span className="ag-help">
            Write it once. The agent fills every form from this, your saved LinkedIn resume and the
            job posting, and lists any answer it had to choose itself in the task result.
          </span>
        </label>
        <button type="submit" className="ag-ghost" disabled={!dirty}>
          {saved && !dirty ? 'Saved' : 'Save profile'}
        </button>
      </form>
    </section>
  );
}
