import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { ExpertPage, ExpertTaskView, TaskCheck } from '@alter-ego/shared';
import {
  checkExpertTask,
  fetchExpertReport,
  fetchExpertTasks,
  saveExpertSettings,
  startExpertTask,
} from '../api/experts';
import { createSchedule, fetchSchedules } from '../api/schedules';
import { TaskAttention } from '../components/TaskAttention';
import { taskTitle } from '../components/taskDetail';
import { useCore } from '../core/CoreContext';
import { Icon, type IconName } from '../components/Icon';
import { FieldList } from './controls';
import { initialDraft, mergeErrors, toInput, withoutEmpty, type DraftObject } from './fields';
import { ReportBlock } from './ReportBlocks';
import { coverageText, currentMonth, monthLabel, shiftMonth, unclearText } from './reports';
import { ScheduleList } from './ScheduleList';
import { nextText, toWhen, whenDraft } from './when';
import { WhenPicker } from './WhenPicker';
import { ResultFacts } from './ValueView';
import { EFFECT_STATE, STATUS, taskOfItem, whenText } from './taskInfo';
import { errorText, useLoad } from './useLoad';

export function Loading(props: { what: string }): JSX.Element {
  return (
    <p className="notice" role="status">
      Loading {props.what}...
    </p>
  );
}

export function Failure(props: { message: string; onRetry?: () => void }): JSX.Element {
  return (
    <div className="error-block" role="alert">
      <p>{props.message}</p>
      {props.onRetry ? (
        <button type="button" className="btn" onClick={props.onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

/* --------------------------------- start ---------------------------------- */

const VERDICT: Record<TaskCheck['decision'], { icon: IconName; tone: string }> = {
  alone: { icon: 'shield', tone: 'alone' },
  ask: { icon: 'approval', tone: 'ask' },
  wait: { icon: 'clock', tone: 'ask' },
  refuse: { icon: 'lock', tone: 'refuse' },
  invalid: { icon: 'warning', tone: 'refuse' },
};

const PAUSE_MS = 500;

export function StartTab(props: {
  expertId: string;
  tasks: ExpertTaskView[];
  onStarted: () => void;
}): JSX.Element {
  const [taskId, setTaskId] = useState(props.tasks[0]?.id ?? '');
  const [started, setStarted] = useState(0);
  const task = props.tasks.find((t) => t.id === taskId) ?? props.tasks[0];
  if (!task) return <p className="empty">This expert has no tasks.</p>;
  return (
    <div className="xp-start">
      {props.tasks.length > 1 ? (
        <div className="xp-seg wide" role="radiogroup" aria-label="Task">
          {props.tasks.map((t) => (
            <label key={t.id}>
              <input
                type="radio"
                name="xp-task"
                checked={t.id === task.id}
                onChange={() => setTaskId(t.id)}
              />
              <span>{t.title}</span>
            </label>
          ))}
        </div>
      ) : null}
      <TaskForm
        key={task.id}
        expertId={props.expertId}
        task={task}
        onStarted={() => {
          setStarted((n) => n + 1);
          props.onStarted();
        }}
      />
      <OpenTasks expertId={props.expertId} tasks={props.tasks} started={started} />
      <Planned expertId={props.expertId} started={started} />
    </div>
  );
}

/** What this expert does by itself. */
function Planned(props: { expertId: string; started: number }): JSX.Element | null {
  const { tasks, settings } = useCore();
  const state = (tasks ?? []).map((t) => `${t.id}:${t.status}`).join();
  const { result, reload } = useLoad(
    fetchSchedules,
    `planned-${props.started}-${state}-${settings?.paused}`,
  );
  if (result.state !== 'ready') return null;
  const own = result.data.filter((s) => s.expert === props.expertId);
  if (own.length === 0) return null;
  return (
    <section aria-labelledby="xp-planned-title">
      <h2 id="xp-planned-title">At set times</h2>
      <ScheduleList schedules={own} onChanged={reload} />
    </section>
  );
}

/** What this expert does now and what waits, right under its form. */
function OpenTasks(props: {
  expertId: string;
  tasks: ExpertTaskView[];
  started: number;
}): JSX.Element | null {
  const { tasks: all } = useCore();
  // Reads again when a task was added or any task changed its state.
  const state = (all ?? []).map((t) => `${t.id}:${t.status}`).join();
  const { result, reload } = useLoad(
    () => fetchExpertTasks(props.expertId),
    `open-${props.expertId}-${props.started}-${state}`,
  );
  if (result.state !== 'ready') return null;
  const open = result.data.filter((t) => t.status === 'running' || t.status === 'queued');
  if (open.length === 0) return null;
  return (
    <section className="xp-open" aria-labelledby="xp-open-title">
      <h2 id="xp-open-title">Now and next</h2>
      <ul>
        {open.map((item) => (
          <li key={item.id}>
            <span className="xp-open-main">
              <strong>{taskTitle(item)}</strong>
              <span className="muted">{taskOfItem(props.tasks, item)?.title ?? 'Task'}</span>
            </span>
            <span className={`chip ${STATUS[item.status].tone}`}>{STATUS[item.status].label}</span>
            <div className="xp-attention">
              <TaskAttention task={item} onChanged={reload} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskForm(props: {
  expertId: string;
  task: ExpertTaskView;
  onStarted: () => void;
}): JSX.Element {
  const { expertId, task } = props;
  const [draft, setDraft] = useState<DraftObject>(() => initialDraft(task.input));
  const [check, setCheck] = useState<TaskCheck | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [planned, setPlanned] = useState(false);
  const [when, setWhen] = useState(() => whenDraft(new Date()));
  const chosen = toWhen(when);
  const converted = useMemo(() => toInput(task.input, draft), [task.input, draft]);
  const localErrors = converted.errors;
  const hasLocal = Object.keys(localErrors).length > 0;
  const inputKey = JSON.stringify(converted.value);
  const latest = useRef(0);

  useEffect(() => {
    if (hasLocal) {
      setCheck(null);
      return undefined;
    }
    const mine = ++latest.current;
    const timer = setTimeout(() => {
      checkExpertTask(expertId, task.id, JSON.parse(inputKey) as Record<string, unknown>)
        .then((answer) => {
          if (mine === latest.current) {
            setCheck(answer);
            setCheckError(null);
          }
        })
        .catch((error: unknown) => {
          if (mine === latest.current) setCheckError(errorText(error));
        });
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [expertId, task.id, inputKey, hasLocal]);

  const invalid = hasLocal || check?.decision === 'invalid';
  const found = mergeErrors(localErrors, check?.decision === 'invalid' ? check.errors : {});
  // An empty form is not a mistake; it becomes one when the owner tries to send it.
  const errors = attempted ? found : withoutEmpty(found, draft);
  const canStart =
    !busy &&
    !hasLocal &&
    check !== null &&
    // A limit that is used up now says nothing about the planned time.
    (planned || check.decision !== 'refuse') &&
    check.decision !== 'invalid';

  const start = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      if (planned) {
        if (!('when' in chosen)) {
          setAttempted(true);
          return;
        }
        const order = { expert: expertId, task: task.id, input: converted.value };
        const saved = await createSchedule({ ...order, when: chosen.when });
        setStarted(
          saved.nextAt ? `Saved. First time: ${nextText(saved.nextAt, new Date())}.` : 'Saved.',
        );
        setPlanned(false);
        setWhen(whenDraft(new Date()));
      } else {
        await startExpertTask(expertId, task.id, converted.value);
        setStarted('Added to the queue.');
      }
      setDraft(initialDraft(task.input));
      setCheck(null);
      setAttempted(false);
      props.onStarted();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const verdict = check ? VERDICT[check.decision] : null;
  return (
    <form
      className="xp-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (canStart) void start();
        else if (invalid) setAttempted(true);
      }}
    >
      <p className="muted">Counts as done when: {task.confirm}</p>
      <FieldList
        idPrefix={`xp-${task.id}`}
        schema={task.input}
        values={draft}
        errors={errors}
        onChange={(next) => {
          setDraft(next);
          setStarted(null);
        }}
      />
      {task.repeats ? (
        <fieldset className="xp-set">
          <legend>When</legend>
          <div className="xp-seg" role="radiogroup" aria-label="When">
            {[false, true].map((later) => (
              <label key={String(later)}>
                <input
                  type="radio"
                  name={`xp-${task.id}-when`}
                  checked={planned === later}
                  onChange={() => {
                    setPlanned(later);
                    setStarted(null);
                  }}
                />
                <span>{later ? 'At set times' : 'Now'}</span>
              </label>
            ))}
          </div>
          {planned ? (
            <WhenPicker
              id={`xp-${task.id}-when`}
              draft={when}
              problem={attempted && 'problem' in chosen ? chosen.problem : null}
              onChange={setWhen}
            />
          ) : null}
        </fieldset>
      ) : null}
      <div className="xp-verdict-slot" aria-live="polite">
        {check &&
        verdict &&
        !(planned && check.decision !== 'invalid') &&
        (check.decision !== 'invalid' || attempted) ? (
          <div className={`xp-verdict ${verdict.tone}`}>
            <Icon name={verdict.icon} size="md" />
            <p>{check.sentence}</p>
          </div>
        ) : null}
        {checkError ? <p className="xp-error">{checkError}</p> : null}
      </div>
      <div className="xp-actions">
        <button type="submit" className="btn primary" disabled={!canStart && !invalid}>
          <Icon name={planned ? 'clock' : 'add'} size="sm" />
          {planned ? 'Save the schedule' : 'Add to queue'}
        </button>
        <span className="notice" role="status">
          {started ?? ''}
        </span>
      </div>
      {problem ? <Failure message={problem} /> : null}
    </form>
  );
}

/* --------------------------------- results -------------------------------- */

export function ResultsTab(props: { expertId: string; tasks: ExpertTaskView[] }): JSX.Element {
  const { result, reload } = useLoad(
    () => fetchExpertTasks(props.expertId),
    `tasks-${props.expertId}`,
  );
  if (result.state === 'loading') return <Loading what="results" />;
  if (result.state === 'error') return <Failure message={result.message} onRetry={reload} />;
  const items = result.data.filter((t) => t.result !== null);
  if (items.length === 0)
    return <p className="empty">No results yet. They appear here when a task finishes.</p>;
  return (
    <ul className="xp-results">
      {items.map((item) => {
        const task = taskOfItem(props.tasks, item);
        return (
          <li key={item.id} className="panel">
            <header className="xp-result-head">
              <h3>{task?.title ?? 'Result'}</h3>
              <time dateTime={item.finishedAt ?? item.createdAt}>
                {whenText(item.finishedAt ?? item.createdAt)}
              </time>
            </header>
            {task && item.result ? (
              <ResultFacts schema={task.result} value={item.result} />
            ) : (
              <p className="notice">This result does not match a task of this expert.</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* -------------------------------- settings -------------------------------- */

export function SettingsTab(props: {
  expertId: string;
  settings: NonNullable<ExpertPage['settings']>;
  onPage: (page: ExpertPage) => void;
}): JSX.Element {
  const { settings } = props;
  const [draft, setDraft] = useState<DraftObject>(() =>
    initialDraft(settings.schema, settings.values),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const converted = toInput(settings.schema, draft);
  const save = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      props.onPage(await saveExpertSettings(props.expertId, converted.value));
      setSaved('Saved.');
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="xp-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (Object.keys(converted.errors).length === 0) void save();
      }}
    >
      <p className="xp-note">
        <Icon name="info" size="sm" />
        Settings are preferences. They never change what this expert may do. For that, see Limits.
      </p>
      <FieldList
        idPrefix="xp-settings"
        schema={settings.schema}
        values={draft}
        errors={converted.errors}
        onChange={(next) => {
          setDraft(next);
          setSaved(null);
        }}
      />
      <div className="xp-actions">
        <button
          type="submit"
          className="btn primary"
          disabled={busy || Object.keys(converted.errors).length > 0}
        >
          Save settings
        </button>
        <span className="notice" role="status">
          {saved ?? ''}
        </span>
      </div>
      {problem ? <Failure message={problem} /> : null}
    </form>
  );
}

/* --------------------------------- reports -------------------------------- */

export function ReportsTab(props: {
  expertId: string;
  reports: ExpertPage['reports'];
}): JSX.Element {
  const [reportId, setReportId] = useState(props.reports[0]?.id ?? '');
  const [month, setMonth] = useState(currentMonth());
  const report = props.reports.find((r) => r.id === reportId) ?? props.reports[0];
  const now = currentMonth();
  const { result, reload } = useLoad(
    () =>
      report
        ? fetchExpertReport(props.expertId, report.id, month)
        : Promise.reject(new Error('No report.')),
    `report-${props.expertId}-${report?.id ?? ''}-${month}`,
  );
  if (!report) return <p className="empty">No reports.</p>;
  return (
    <div className="xp-report-page">
      <div className="xp-report-head">
        {props.reports.length > 1 ? (
          <div className="xp-seg" role="radiogroup" aria-label="Report">
            {props.reports.map((r) => (
              <label key={r.id}>
                <input
                  type="radio"
                  name="xp-report"
                  checked={r.id === report.id}
                  onChange={() => setReportId(r.id)}
                />
                <span>{r.title}</span>
              </label>
            ))}
          </div>
        ) : (
          <h3>{report.title}</h3>
        )}
        <div className="xp-month" role="group" aria-label="Month">
          <button
            type="button"
            className="btn"
            aria-label="Earlier month"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <Icon name="collapse" size="sm" />
          </button>
          <strong aria-live="polite">{monthLabel(month)}</strong>
          <button
            type="button"
            className="btn"
            aria-label="Later month"
            disabled={month >= now}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <Icon name="expand" size="sm" />
          </button>
        </div>
      </div>
      {result.state === 'loading' ? <Loading what="the report" /> : null}
      {result.state === 'error' ? <Failure message={result.message} onRetry={reload} /> : null}
      {result.state === 'ready' ? (
        <>
          <p className="notice">
            {coverageText(result.data)}.
            {unclearText(result.data.unclear) ? ` ${unclearText(result.data.unclear)}` : ''}
          </p>
          {result.data.entries === 0 && result.data.blocks.length === 0 ? (
            <p className="empty">Nothing to show for this month.</p>
          ) : (
            <div className="xp-report">
              {result.data.blocks.map((block, index) => (
                <ReportBlock key={index} block={block} />
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------- permissions ------------------------------ */

const CAPABILITY_TEXT: Record<string, string> = {
  browser: 'Use your browser',
  'documents.read': 'Read documents you allowed',
  files: 'Work with your folders',
  shell: 'Run commands in a sandbox',
  message: 'Tell you something on the board',
};

export function PermissionsTab(props: { permissions: ExpertPage['permissions'] }): JSX.Element {
  const p = props.permissions;
  const group = (
    title: string,
    items: string[],
    text?: (v: string) => string,
  ): JSX.Element | null =>
    items.length === 0 ? null : (
      <div>
        <dt>{title}</dt>
        <dd>
          <ul className="xp-plainlist">
            {items.map((item) => (
              <li key={item}>{text ? text(item) : item}</li>
            ))}
          </ul>
        </dd>
      </div>
    );
  return (
    <div className="panel">
      <p className="muted">
        What this expert asks for. It gets nothing else. The limits decide what it may do with it.
      </p>
      <dl className="xp-facts">
        {group('It may', p.capabilities, (c) => CAPABILITY_TEXT[c] ?? c)}
        {group('Websites', p.sites)}
        {group('Any website a link leads to', p.follows)}
        {group('Facts about you', p.facts)}
        {group('Document groups', p.documents)}
        {group('Secrets from the vault', p.vault)}
      </dl>
    </div>
  );
}

/* -------------------------------- activity -------------------------------- */

export function ActivityTab(props: { expertId: string; tasks: ExpertTaskView[] }): JSX.Element {
  const { result, reload } = useLoad(
    () => fetchExpertTasks(props.expertId),
    `activity-${props.expertId}`,
  );
  if (result.state === 'loading') return <Loading what="activity" />;
  if (result.state === 'error') return <Failure message={result.message} onRetry={reload} />;
  if (result.data.length === 0) return <p className="empty">Nothing has happened yet.</p>;
  return (
    <ul className="xp-activity">
      {result.data.map((item) => {
        const task = taskOfItem(props.tasks, item);
        const status = STATUS[item.status];
        const effect = item.effectState ? EFFECT_STATE[item.effectState] : null;
        return (
          <li key={item.id}>
            <time dateTime={item.createdAt}>{whenText(item.createdAt)}</time>
            <span className="xp-open-main">
              <strong>{taskTitle(item)}</strong>
              <span className="muted">{task?.title ?? 'Task'}</span>
            </span>
            <span className="xp-chips">
              <span className={`chip ${status.tone}`}>{status.label}</span>
              {effect ? <span className={`chip ${effect.tone}`}>{effect.label}</span> : null}
            </span>
            {item.error ? <p className="xp-error small">{item.error}</p> : null}
            <div className="xp-attention">
              <TaskAttention task={item} onChanged={reload} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
