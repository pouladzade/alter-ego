import type { JSX } from 'react';
import { WEEKDAYS } from '@alter-ego/shared';
import { DAY_SHORT, type WhenDraft } from './when';

const KINDS: readonly { kind: WhenDraft['kind']; label: string }[] = [
  { kind: 'weekly', label: 'On days' },
  { kind: 'hours', label: 'Every few hours' },
  { kind: 'once', label: 'One time' },
];

/** Days and time of something that happens by itself. */
export function WhenPicker(props: {
  id: string;
  draft: WhenDraft;
  problem: string | null;
  onChange: (draft: WhenDraft) => void;
}): JSX.Element {
  const { id, draft, onChange } = props;
  const time = (
    <div className="field">
      <label htmlFor={`${id}-time`}>Time</label>
      <input
        id={`${id}-time`}
        type="time"
        value={draft.time}
        onChange={(e) => onChange({ ...draft, time: e.target.value })}
      />
    </div>
  );
  return (
    <div className="xp-when">
      <div className="xp-seg" role="radiogroup" aria-label="How often">
        {KINDS.map(({ kind, label }) => (
          <label key={kind}>
            <input
              type="radio"
              name={`${id}-kind`}
              checked={draft.kind === kind}
              onChange={() => onChange({ ...draft, kind })}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <div className="xp-when-fields">
        {draft.kind === 'weekly' ? (
          <>
            <div className="field">
              <span id={`${id}-days`}>Days</span>
              <div className="xp-days" role="group" aria-labelledby={`${id}-days`}>
                {WEEKDAYS.map((day) => (
                  <label key={day}>
                    <input
                      type="checkbox"
                      checked={draft.days.includes(day)}
                      onChange={(e) =>
                        onChange({
                          ...draft,
                          days: e.target.checked
                            ? [...draft.days, day]
                            : draft.days.filter((d) => d !== day),
                        })
                      }
                    />
                    <span>{DAY_SHORT[day]}</span>
                  </label>
                ))}
              </div>
            </div>
            {time}
          </>
        ) : draft.kind === 'hours' ? (
          <div className="field">
            <label htmlFor={`${id}-every`}>Hours between two times</label>
            <input
              id={`${id}-every`}
              type="number"
              min={1}
              max={168}
              value={draft.every}
              onChange={(e) => onChange({ ...draft, every: e.target.value })}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor={`${id}-date`}>Day</label>
              <input
                id={`${id}-date`}
                type="date"
                value={draft.date}
                onChange={(e) => onChange({ ...draft, date: e.target.value })}
              />
            </div>
            {time}
          </>
        )}
      </div>
      {props.problem ? (
        <p className="xp-error" role="alert">
          {props.problem}
        </p>
      ) : null}
    </div>
  );
}
