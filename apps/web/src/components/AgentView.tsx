import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { AgentSettings, AgentTask, CreateAgentTaskInput } from '@alter-ego/shared';
import { SUBMISSION_KINDS } from '@alter-ego/shared';
import {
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
import type { SectionId } from '../sections';
import { AgentLive } from './AgentLive';
import { CortexField } from './CortexField';
import { cortexState } from './cortexState';
import { TaskDetail } from './TaskDetail';
import { Icon } from './Icon';
import { useAgentEvents } from './useAgentEvents';
import { KIND_LABEL, taskSubtitle, taskTitle } from './taskDetail';
import './agent.css';

type QueueKind = 'gmail_send' | 'linkedin_search';

const POLL_MS = 3000;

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

export interface AgentViewProps {
  current: string;
  onNavigate: (section: SectionId) => void;
  initialKind?: QueueKind | null;
  onQueueConsumed?: () => void;
}

export function AgentView({ current, onNavigate, initialKind, onQueueConsumed }: AgentViewProps) {
  const [tasks, setTasks] = useState<AgentTask[] | null>(null);
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [runner, setRunner] = useState<RunnerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { events, streaming, error: feedError } = useAgentEvents();

  const refresh = useCallback(async () => {
    try {
      const [t, s, r] = await Promise.all([fetchAgentTasks(), fetchAgentSettings(), fetchRunner()]);
      setTasks(t);
      setSettings(s);
      setRunner(r);
      setError(null);
    } catch (err) {
      setRunner(null);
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

  const snapshot = useMemo(() => cortexState(events, runner), [events, runner]);

  if (!settings || !tasks) {
    return (
      <div className="ag">
        <p className="ag-muted">{error ?? 'Loading the board…'}</p>
      </div>
    );
  }

  const selectedTask = tasks.find((t) => t.id === selectedId) ?? null;

  const paceLeft =
    view.lastSubmission === null ? 0 : settings.pacingSeconds - (now - view.lastSubmission) / 1000;
  const capReached = view.usedToday >= settings.dailyCap;

  return (
    <div className="ag cortex-board">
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

      <div className="ag-board">
        <div className="ag-area ag-area-core">
          <CortexField
            snapshot={snapshot}
            current={current}
            onNavigate={(domain) => onNavigate(domain)}
          />
        </div>

        <div className="ag-area ag-area-working">
          <Bay
            running={view.running}
            now={now}
            paused={settings.paused}
            runner={runner ?? { state: 'idle', taskId: null }}
            queued={view.queued.length}
            onStart={() => void act(startRunner)}
            onStop={() => void act(stopRunner)}
            onOpen={(id) => setSelectedId(id)}
          />
        </div>

        <div className="ag-area ag-area-live">
          <AgentLive events={events} streaming={streaming} feedError={feedError} />
        </div>

        <div className="ag-area ag-area-today">
          <Capacity
            settings={settings}
            used={view.usedToday}
            paceLeft={paceLeft}
            capReached={capReached}
          />
        </div>

        <div className="ag-area ag-area-tasks">
          <Rack
            title="Queue"
            empty="Nothing waiting. Add a job link or an email on the right."
            tasks={view.queued}
            now={now}
            onOpen={(id) => setSelectedId(id)}
          />
          <Rack
            title="Finished"
            empty="Finished tasks appear here."
            tasks={view.finished.slice(0, 30)}
            now={now}
            onOpen={(id) => setSelectedId(id)}
          />
        </div>

        <div className="ag-area ag-area-add">
          <AddTask
            key={initialKind ?? 'add-task'}
            initialKind={initialKind ?? null}
            onCreate={(input) => act(() => createAgentTask(input))}
            onConsumed={onQueueConsumed}
          />
        </div>

        <details className="ag-area ag-area-about ag-disclosure">
          <summary>
            <span>About you</span>
            <Icon name="expand" />
          </summary>
          <Profile
            settings={settings}
            onSave={(patch) => act(() => updateAgentSettings(patch))}
            onChanged={() => void refresh()}
          />
        </details>

        <details className="ag-area ag-area-limits ag-disclosure">
          <summary>
            <span>Limits</span>
            <Icon name="expand" />
          </summary>
          <Limits settings={settings} onSave={(patch) => act(() => updateAgentSettings(patch))} />
        </details>
      </div>

      {selectedTask && (
        <TaskDetail
          task={selectedTask}
          onClose={() => setSelectedId(null)}
          onChanged={() => void refresh()}
        />
      )}
    </div>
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
  onOpen,
}: {
  running: AgentTask[];
  now: number;
  paused: boolean;
  runner: RunnerStatus;
  queued: number;
  onStart: () => void;
  onStop: () => void;
  onOpen: (id: string) => void;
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
            <Icon name="stop" /> {runner.state === 'stopping' ? 'Stopping…' : 'Stop'}
          </button>
        ) : (
          <button
            type="button"
            className="ag-run"
            onClick={onStart}
            disabled={paused || queued === 0}
          >
            <Icon name="play" /> Start
          </button>
        )}
      </div>
      {running.length === 0 ? (
        <p className="ag-idle">{active ? 'Starting the next task…' : idleText}</p>
      ) : (
        running.map((t) => <Strip key={t.id} task={t} now={now} onOpen={onOpen} />)
      )}
    </section>
  );
}

function Rack({
  title,
  empty,
  tasks,
  now,
  onOpen,
}: {
  title: string;
  empty: string;
  tasks: AgentTask[];
  now: number;
  onOpen: (id: string) => void;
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
              <Strip task={t} now={now} onOpen={onOpen} />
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
  onOpen,
}: {
  task: AgentTask;
  now: number;
  onOpen: (id: string) => void;
}) {
  const label = KIND_LABEL[task.kind];
  const when = task.finishedAt ?? task.startedAt ?? task.createdAt;
  return (
    <button
      type="button"
      className={`ag-strip st-${task.status} k-${task.kind}`}
      data-task-strip={task.id}
      onClick={() => onOpen(task.id)}
    >
      <span className="ag-code" title={label.name}>
        {label.code}
      </span>
      <span className="ag-strip-main">
        <span className="ag-strip-title">{taskTitle(task) || label.name}</span>
        <span className="ag-strip-meta">
          <span className={`ag-lamp st-${task.status}`} aria-hidden="true" />
          {taskSubtitle(task)} · {relative(when, now)}
        </span>
      </span>
    </button>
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

function AddTask({
  initialKind,
  onCreate,
  onConsumed,
}: {
  initialKind?: QueueKind | null;
  onCreate: (input: CreateAgentTaskInput) => Promise<void>;
  onConsumed?: (() => void) | undefined;
}) {
  const [kind, setKind] = useState<Draft>(initialKind ?? 'linkedin_apply');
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

  useEffect(() => {
    if (initialKind !== undefined && initialKind !== null) {
      onConsumed?.();
    }
    // The tab is initialized from initialKind via the keyed remount; run once.
  }, []);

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
                  'work permit = Example Work Permit\nstart date = within 3 months\nsalary = 100000'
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
              placeholder="from:hosting-support newer_than:7d"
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
              'work permit = Example Work Permit\nstart date = within 3 months\nlanguages = English fluent, German B1\nsalary = 90000 per year\nlocation = Berlin, hybrid or remote'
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
