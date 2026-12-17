import { useEffect, useMemo, useState } from 'react';
import type { AgentTask } from '@alter-ego/shared';
import type { RunnerStatus } from '../api/agent';
import { useCore } from '../core/CoreContext';
import { ActivityLog } from './ActivityLog';
import { Icon, type IconName } from './Icon';
import { TaskAttention } from './TaskAttention';
import { TaskDetail } from './TaskDetail';
import { KIND_LABEL, taskSubtitle, taskTitle } from './taskDetail';
import './agent.css';

function relative(iso: string | null, now: number): string {
  if (!iso) return '';
  const secs = Math.round((now - Date.parse(iso)) / 1000);
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

/** The work of all experts in one place: what runs now, the queue, what finished, and every step. */
export function TasksView() {
  const [now, setNow] = useState(() => Date.now());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { events, streaming, feedError, tasks, settings, runner, error, refresh } = useCore();

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const view = useMemo(() => {
    const list = tasks ?? [];
    return {
      running: list.filter((t) => t.status === 'running'),
      queued: list.filter((t) => t.status === 'queued').reverse(),
      finished: list.filter((t) => ['succeeded', 'failed', 'cancelled'].includes(t.status)),
    };
  }, [tasks]);

  const selectedTask = tasks?.find((t) => t.id === selectedId) ?? null;

  return (
    <div className="cortex-board">
      {error && (
        <p className="ag-banner ag-banner-error" role="alert">
          {error}
        </p>
      )}
      {!settings || !tasks ? (
        error === null && <p className="notice">Loading the tasks...</p>
      ) : (
        <div className="tasks-grid">
          <div className="tasks-main">
            <Bay
              running={view.running}
              now={now}
              paused={settings.paused}
              runner={runner}
              queued={view.queued.length}
              onOpen={(id) => setSelectedId(id)}
            />
            <TasksPanel
              queued={view.queued}
              finished={view.finished.slice(0, 30)}
              now={now}
              onOpen={(id) => setSelectedId(id)}
            />
          </div>
          <ActivityLog events={events} streaming={streaming} feedError={feedError} />
        </div>
      )}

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

function Bay({
  running,
  now,
  paused,
  runner,
  queued,
  onOpen,
}: {
  running: AgentTask[];
  now: number;
  paused: boolean;
  runner: RunnerStatus | null;
  queued: number;
  onOpen: (id: string) => void;
}) {
  const active = runner !== null && runner.state !== 'idle';
  const idleText = paused
    ? 'Autopilot is off, so nothing runs.'
    : queued === 0
      ? 'Nothing. Start a task on the page of an expert.'
      : 'Nothing yet. Press Start to work through the queue.';
  return (
    <section className="panel" aria-labelledby="working-title">
      <div className="task-group">
        <h3 id="working-title">Working now</h3>
        {running.length === 0 ? (
          <p className="muted">{active ? 'Starting the next task...' : idleText}</p>
        ) : (
          running.map((t) => <Strip key={t.id} task={t} now={now} onOpen={onOpen} />)
        )}
      </div>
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
        tasks.map((t) => (
          <div key={t.id} className="task-item">
            <Strip task={t} now={now} onOpen={onOpen} />
            <TaskAttention task={t} />
          </div>
        ))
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
