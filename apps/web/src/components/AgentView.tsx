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
import { capacityStatus } from './capacity';
import { CortexField } from './CortexField';
import { cortexState } from './cortexState';
import { TaskDetail } from './TaskDetail';
import { Icon, type IconName } from './Icon';
import { useAgentEvents } from './useAgentEvents';
import { KIND_LABEL, taskSubtitle, taskTitle } from './taskDetail';
import './agent.css';

type QueueKind = 'gmail_send' | 'linkedin_search';

const POLL_MS = 3000;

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
    return {
      running: list.filter((t) => t.status === 'running'),
      queued: list.filter((t) => t.status === 'queued').reverse(),
      finished: list.filter((t) => ['succeeded', 'failed', 'cancelled'].includes(t.status)),
    };
  }, [tasks]);

  const submissions = useMemo(() => {
    const list = tasks ?? [];
    return list
      .map(countedAt)
      .filter((t): t is number => t !== null)
      .sort((a, b) => b - a);
  }, [tasks]);

  const snapshot = useMemo(() => cortexState(events, runner), [events, runner]);

  if (!settings || !tasks) {
    return (
      <div className="ag">
        <p className="ag-muted">{error ?? 'Loading the board…'}</p>
      </div>
    );
  }

  const selectedTask = tasks.find((t) => t.id === selectedId) ?? null;

  const capacity = capacityStatus(settings, submissions, now);

  return (
    <div className="ag cortex-board board">
      <h1 className="sr-only" id="board-title">
        Agent board
      </h1>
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
        <CortexField
          snapshot={snapshot}
          current={current}
          onNavigate={(domain) => onNavigate(domain)}
        />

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

        <AgentLive events={events} streaming={streaming} feedError={feedError} />

        <Capacity settings={settings} capacity={capacity} />

        <TasksPanel
          queued={view.queued}
          finished={view.finished.slice(0, 30)}
          now={now}
          onOpen={(id) => setSelectedId(id)}
        />

        <AddTask
          key={initialKind ?? 'add-task'}
          initialKind={initialKind ?? null}
          onCreate={(input) => act(() => createAgentTask(input))}
          onConsumed={onQueueConsumed}
        />

        <details className="panel disclosure about">
          <summary>
            <h2>About you</h2>
            <Icon name="expand" />
          </summary>
          <div>
            <Profile
              settings={settings}
              onSave={(patch) => act(() => updateAgentSettings(patch))}
              onChanged={() => void refresh()}
            />
          </div>
        </details>

        <details className="panel disclosure limits">
          <summary>
            <h2>Limits</h2>
            <Icon name="expand" />
          </summary>
          <div>
            <Limits settings={settings} onSave={(patch) => act(() => updateAgentSettings(patch))} />
          </div>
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

function secondsLabel(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${s % 60} s`;
}

function Capacity({
  settings,
  capacity,
}: {
  settings: AgentSettings;
  capacity: ReturnType<typeof capacityStatus>;
}) {
  const pct =
    settings.dailyCap <= 0
      ? 0
      : Math.min(100, Math.round((capacity.usedToday / settings.dailyCap) * 100));
  const nextLabel = capacity.capReached
    ? 'Daily limit reached'
    : capacity.nextInSeconds > 0
      ? secondsLabel(capacity.nextInSeconds)
      : 'Now';
  const breakLabel = capacity.onBreak
    ? `On break · ${clock(capacity.breakRemainingSeconds)} remaining`
    : `After ${settings.breakAfter} in a row`;
  return (
    <section className="panel today" aria-labelledby="today-title">
      <div className="panel-heading">
        <h2 id="today-title">Today</h2>
        <Icon name="limit" />
      </div>
      <div className="capacity-count">
        {String(capacity.usedToday).padStart(2, '0')} <small>/ {settings.dailyCap}</small>
      </div>
      <p className="muted">Applications sent</p>
      <div
        className="meter"
        role="progressbar"
        aria-label="Applications sent today"
        aria-valuenow={capacity.usedToday}
        aria-valuemax={settings.dailyCap}
        aria-valuemin={0}
      >
        <div className="meter-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="capacity-meta">
        <div>
          <span className="small muted">Next allowed</span>
          <strong className="mono">{nextLabel}</strong>
        </div>
        <div>
          <span className="small muted">Break</span>
          <strong className="mono">{breakLabel}</strong>
        </div>
      </div>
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
  const stopping = runner.state === 'stopping';
  const idleText = paused
    ? 'Autopilot is off. Turn it on, then press Start.'
    : queued === 0
      ? 'The agent is idle. Add a task, then press Start.'
      : 'The agent is idle. Press Start to work through the queue.';
  return (
    <section className="panel working" aria-labelledby="working-title">
      <div className="panel-heading">
        <h2 id="working-title">Working now</h2>
        {active ? (
          <button type="button" className="btn danger" onClick={onStop} disabled={stopping}>
            <Icon name="stop" size="sm" /> {stopping ? 'Stop requested' : 'Stop'}
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={onStart}
            disabled={paused || queued === 0}
          >
            <Icon name="play" size="sm" /> Start
          </button>
        )}
      </div>
      {running.length === 0 ? (
        <p className="muted">{active ? 'Starting the next task…' : idleText}</p>
      ) : (
        running.map((t) => <Strip key={t.id} task={t} now={now} onOpen={onOpen} />)
      )}
    </section>
  );
}

const KIND_ICONS: Record<AgentTask['kind'], IconName> = {
  linkedin_apply: 'apply',
  linkedin_search: 'search',
  gmail_send: 'mail-send',
  gmail_read: 'mail-read',
};

const STATUS_CHIP: Record<AgentTask['status'], { icon: IconName; label: string }> = {
  queued: { icon: 'queue', label: 'Queued' },
  running: { icon: 'running', label: 'Running' },
  succeeded: { icon: 'success', label: 'Succeeded' },
  failed: { icon: 'failed', label: 'Failed' },
  cancelled: { icon: 'cancelled', label: 'Cancelled' },
};

function TasksPanel({
  queued,
  finished,
  now,
  onOpen,
}: {
  queued: AgentTask[];
  finished: AgentTask[];
  now: number;
  onOpen: (id: string) => void;
}) {
  return (
    <section className="panel tasks" aria-label="Queue and finished tasks">
      <TaskGroup title="Queue" empty="No queued tasks." tasks={queued} now={now} onOpen={onOpen} />
      <TaskGroup
        title="Finished"
        empty="No finished tasks."
        tasks={finished}
        now={now}
        onOpen={onOpen}
      />
    </section>
  );
}

function TaskGroup({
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
    <div className="task-group">
      <h3>
        {title} <span className="muted mono">{tasks.length}</span>
      </h3>
      {tasks.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        tasks.map((t) => <Strip key={t.id} task={t} now={now} onOpen={onOpen} />)
      )}
    </div>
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
  const chip = STATUS_CHIP[task.status];
  return (
    <button
      type="button"
      className="task-strip"
      data-task-strip={task.id}
      onClick={() => onOpen(task.id)}
    >
      <Icon name={KIND_ICONS[task.kind]} />
      <span className="task-strip-main">
        <strong>{taskTitle(task) || label.name}</strong>
        <span className="subject">
          {taskSubtitle(task)} · {relative(when, now)}
        </span>
      </span>
      <span className={`chip ${task.status}`}>
        <Icon name={chip.icon} size="sm" /> {chip.label}
      </span>
    </button>
  );
}

/* --------------------------------- add task -------------------------------- */

type Draft = 'linkedin_apply' | 'gmail_send' | 'linkedin_search' | 'gmail_read';

const DRAFTS: ReadonlyArray<{ id: Draft; label: string; icon: IconName }> = [
  { id: 'linkedin_apply', label: 'LinkedIn apply', icon: 'apply' },
  { id: 'linkedin_search', label: 'LinkedIn search', icon: 'search' },
  { id: 'gmail_send', label: 'Gmail send', icon: 'mail-send' },
  { id: 'gmail_read', label: 'Gmail read', icon: 'mail-read' },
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

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextBy: Record<string, number> = {
      ArrowRight: (index + 1) % DRAFTS.length,
      ArrowLeft: (index + DRAFTS.length - 1) % DRAFTS.length,
      ArrowDown: (index + 2) % DRAFTS.length,
      ArrowUp: (index + DRAFTS.length - 2) % DRAFTS.length,
      Home: 0,
      End: DRAFTS.length - 1,
    };
    const next = nextBy[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const nextId = DRAFTS[next]?.id;
    if (nextId === undefined) return;
    setKind(nextId);
    document.getElementById(`tab-${nextId}`)?.focus();
  };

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
    <section className="panel add" aria-labelledby="add-title">
      <div className="panel-heading">
        <h2 id="add-title">Add to queue</h2>
        <Icon name="add" />
      </div>
      <div className="tabs" role="tablist" aria-label="Task kind">
        {DRAFTS.map((d, index) => (
          <button
            key={d.id}
            id={`tab-${d.id}`}
            type="button"
            role="tab"
            aria-selected={kind === d.id}
            aria-controls="add-task-form"
            tabIndex={kind === d.id ? 0 : -1}
            className="tab"
            onClick={() => setKind(d.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            <Icon name={d.icon} size="sm" /> {d.label}
          </button>
        ))}
      </div>

      <form
        id="add-task-form"
        role="tabpanel"
        aria-label="Add task form"
        className="queue-form"
        onSubmit={(e) => void submit(e)}
      >
        {kind === 'linkedin_apply' && (
          <>
            <div className="field">
              <label htmlFor="job-url">Job link</label>
              <input
                id="job-url"
                required
                type="url"
                placeholder="https://www.linkedin.com/jobs/view/…"
                value={f.jobUrl}
                onChange={(e) => set({ jobUrl: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="apply-answers">Extra answers for this job (optional)</label>
              <textarea
                id="apply-answers"
                rows={4}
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
            </div>
          </>
        )}
        {kind === 'gmail_send' && (
          <>
            <div className="field">
              <label htmlFor="mail-to">To</label>
              <input
                id="mail-to"
                required
                type="email"
                value={f.to}
                onChange={(e) => set({ to: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="mail-subject">Subject</label>
              <input
                id="mail-subject"
                required
                value={f.subject}
                onChange={(e) => set({ subject: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="mail-message">Message</label>
              <textarea
                id="mail-message"
                required
                rows={5}
                value={f.body}
                onChange={(e) => set({ body: e.target.value })}
              />
            </div>
          </>
        )}
        {kind === 'linkedin_search' && (
          <>
            <div className="field">
              <label htmlFor="search-keywords">Keywords</label>
              <input
                id="search-keywords"
                required
                value={f.keywords}
                onChange={(e) => set({ keywords: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="search-location">Location</label>
              <input
                id="search-location"
                value={f.location}
                onChange={(e) => set({ location: e.target.value })}
              />
            </div>
            <label className="ag-check field">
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
          <div className="field">
            <label htmlFor="mail-query">Gmail search</label>
            <input
              id="mail-query"
              required
              placeholder="from:hosting-support newer_than:7d"
              value={f.query}
              onChange={(e) => set({ query: e.target.value })}
            />
          </div>
        )}
        <button type="submit" className="btn primary">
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
    <div className="field">
      <label htmlFor={`limit-${key}`}>{label}</label>
      <span className="ag-unit">
        <input
          id={`limit-${key}`}
          inputMode="numeric"
          value={v[key]}
          onChange={(e) => setV((p) => ({ ...p, [key]: e.target.value.replace(/\D/g, '') }))}
        />
        {unit}
      </span>
    </div>
  );
  return (
    <div className="queue-form">
      <form
        className="queue-form"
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
        <button type="submit" className="btn primary">
          Save limits
        </button>
      </form>
      <p className="ag-help">
        Any site warning or CAPTCHA stops the agent until you resume it here.
      </p>
    </div>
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
    <div className="queue-form">
      <div className="queue-form">
        <div className="field">
          <label htmlFor="profile-paste">Paste anything about you</label>
          <textarea
            id="profile-paste"
            rows={4}
            placeholder="Your resume, a LinkedIn About section, an email with your details…"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            disabled={reading}
          />
        </div>
        <button
          type="button"
          className="btn"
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
        className="queue-form"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave({ profile: text }).then(() => setSaved(true));
        }}
      >
        <div className="field">
          <label htmlFor="profile-answers">Your standing answers</label>
          <textarea
            id="profile-answers"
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
        </div>
        <button type="submit" className="btn primary" disabled={!dirty}>
          {saved && !dirty ? 'Saved' : 'Save profile'}
        </button>
      </form>
    </div>
  );
}
