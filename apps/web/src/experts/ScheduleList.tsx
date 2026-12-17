import { useId, useState, type JSX } from 'react';
import type { ChangeScheduleInput, ScheduleView } from '@alter-ego/shared';
import { changeSchedule, removeSchedule } from '../api/schedules';
import { Icon } from '../components/Icon';
import { Switch } from '../components/Switch';
import { FieldList } from './controls';
import { initialDraft, labelOf, toInput } from './fields';
import { expertHash } from './route';
import { STATUS, whenText } from './taskInfo';
import { errorText } from './useLoad';
import { nextText, toWhen, whenDraft } from './when';
import { WhenPicker } from './WhenPicker';

/** What was asked for, in one line: "People: recruiters, How many: 5". */
function formInWords(schedule: ScheduleView): string {
  return Object.entries(schedule.form?.properties ?? {})
    .flatMap(([name, field]) => {
      const value = schedule.input[name];
      const plain = typeof value === 'string' || typeof value === 'number';
      return plain && value !== '' ? [`${labelOf(name, field)}: ${value}`] : [];
    })
    .join(', ');
}

function lastInWords(schedule: ScheduleView): string | null {
  if (!schedule.lastAt) return null;
  const how = schedule.lastNote
    ? `did not start. ${schedule.lastNote}`
    : schedule.lastTask
      ? STATUS[schedule.lastTask.status].label.toLowerCase()
      : 'started';
  return `Last time, ${whenText(schedule.lastAt)}: ${how}`;
}

/** What happens by itself, with its switch, its next time, and the way to change it. */
export function ScheduleList(props: {
  schedules: ScheduleView[];
  /** Leave out on the page of the expert itself. */
  showExpert?: boolean;
  onChanged: () => void;
}): JSX.Element {
  return (
    <ul className="xp-plans">
      {props.schedules.map((schedule) => (
        <Plan
          key={schedule.id}
          schedule={schedule}
          showExpert={props.showExpert === true}
          onChanged={props.onChanged}
        />
      ))}
    </ul>
  );
}

function Plan(props: {
  schedule: ScheduleView;
  showExpert: boolean;
  onChanged: () => void;
}): JSX.Element {
  const { schedule, onChanged } = props;
  const [open, setOpen] = useState<'change' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const details = formInWords(schedule);
  const last = lastInWords(schedule);

  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      setOpen(null);
      onChanged();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  const save = (change: ChangeScheduleInput): Promise<void> =>
    act(() => changeSchedule(schedule.id, change));

  return (
    <li>
      <div className="xp-plan-main">
        <strong>{schedule.taskTitle}</strong>
        <span>
          {schedule.sentence}
          {props.showExpert ? (
            <>
              {' · '}
              <a href={expertHash(schedule.expert)}>{schedule.expertName}</a>
            </>
          ) : null}
        </span>
        {details ? <span className="muted">{details}</span> : null}
        {schedule.on && schedule.nextAt ? (
          <span className="muted">Next: {nextText(schedule.nextAt, new Date())}</span>
        ) : null}
        {last ? <span className="muted">{last}</span> : null}
        {schedule.on && schedule.blocked ? (
          <span className="xp-plan-blocked">
            <Icon name="warning" size="sm" />
            {schedule.blocked}
          </span>
        ) : null}
      </div>
      <Switch
        on={schedule.on}
        busy={busy}
        label={`${schedule.taskTitle}, ${schedule.sentence}`}
        onToggle={() => {
          // A single time that is over needs a new time first.
          if (!schedule.on && schedule.when.kind === 'once') setOpen('change');
          else void save({ on: !schedule.on });
        }}
      />
      <div className="xp-actions">
        <button
          type="button"
          className="btn"
          aria-expanded={open === 'change'}
          onClick={() => setOpen(open === 'change' ? null : 'change')}
        >
          Change
        </button>
        {open === 'delete' ? (
          <>
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() => void act(() => removeSchedule(schedule.id))}
            >
              Delete for good
            </button>
            <button type="button" className="btn quiet" onClick={() => setOpen(null)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" className="btn quiet" onClick={() => setOpen('delete')}>
            Delete
          </button>
        )}
      </div>
      {open === 'change' ? <ChangePlan schedule={schedule} busy={busy} onSave={save} /> : null}
      {problem ? (
        <p className="xp-error" role="alert">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

function ChangePlan(props: {
  schedule: ScheduleView;
  busy: boolean;
  onSave: (change: ChangeScheduleInput) => Promise<void>;
}): JSX.Element {
  const { schedule } = props;
  const { form } = schedule;
  const id = useId();
  const [when, setWhen] = useState(() => whenDraft(new Date(), schedule.when));
  const [draft, setDraft] = useState(() => (form ? initialDraft(form, schedule.input) : {}));
  const [tried, setTried] = useState(false);
  const chosen = toWhen(when);
  const input = form ? toInput(form, draft) : null;
  const errors = input?.errors ?? {};

  const save = (): void => {
    setTried(true);
    if (!('when' in chosen) || Object.keys(errors).length > 0) return;
    // The time is sent only when it is new, so that "every 3 hours" is not counted anew.
    const moved = !schedule.on || JSON.stringify(chosen.when) !== JSON.stringify(schedule.when);
    void props.onSave({
      ...(moved ? { when: chosen.when, on: true } : {}),
      ...(input ? { input: input.value } : {}),
    });
  };

  return (
    <form
      className="xp-form xp-plan-change"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <WhenPicker
        id={id}
        draft={when}
        problem={tried && 'problem' in chosen ? chosen.problem : null}
        onChange={setWhen}
      />
      {form ? (
        <FieldList
          idPrefix={id}
          schema={form}
          values={draft}
          errors={tried ? errors : {}}
          onChange={setDraft}
        />
      ) : null}
      <div className="xp-actions">
        <button type="submit" className="btn primary" disabled={props.busy}>
          Save
        </button>
      </div>
    </form>
  );
}
