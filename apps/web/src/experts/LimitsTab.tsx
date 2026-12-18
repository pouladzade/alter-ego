import { useEffect, useRef, useState, type JSX } from 'react';
import type { ExpertPage, LimitControl, LimitMode, LimitView } from '@alter-ego/shared';
import { saveExpertLimit, resetExpertLimit } from '../api/experts';
import { Icon } from '../components/Icon';
import { ListControl } from './controls';
import { errorText } from './useLoad';
import {
  dayPace,
  durationWords,
  limitDraft,
  checkTotal,
  limitValues,
  loosenings,
  ruleInForce,
  suggestionApplies,
  sameRule,
  type LimitChange,
  type LimitDraft,
} from './limits';
import { LimitUsage } from './ReportBlocks';
import type { LimitValues } from '@alter-ego/shared';

const MODES: { value: LimitMode; label: string }[] = [
  { value: 'alone', label: 'Alone' },
  { value: 'ask', label: 'Ask' },
  { value: 'blocked', label: 'Blocked' },
];

const SOURCE: Record<LimitView['from'], string> = {
  expert: 'Your rule for this expert.',
  all: 'Your rule for all experts.',
  start: 'Starting rule. You have not changed it.',
};

/** The rules of one expert, or the total of all experts: one row for each. */
export function LimitsTab(props: {
  expertId: string;
  limits: LimitView[];
  onPage: (page: ExpertPage) => void;
}): JSX.Element {
  const [saved, setSaved] = useState<{ effect: string; text: string } | null>(null);
  return (
    <div className="xp-lines">
      {props.limits.map((limit) => (
        // A new rule from the server starts the form again from that rule.
        <LimitRow
          key={`${limit.effect}-${JSON.stringify(limit.rule)}`}
          expertId={props.expertId}
          limit={limit}
          total={limit.effect === 'outgoing'}
          onPage={props.onPage}
          saved={saved?.effect === limit.effect ? saved.text : null}
          onSaved={(text) => setSaved(text === null ? null : { effect: limit.effect, text })}
        />
      ))}
    </div>
  );
}

function NumberBox(props: {
  label: string;
  value: string;
  unit?: string;
  error: string | undefined;
  onChange: (v: string) => void;
  money?: boolean;
  required?: boolean | undefined;
  id: string;
}): JSX.Element {
  return (
    <div className="xp-num">
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        type="text"
        inputMode={props.money ? 'decimal' : 'numeric'}
        value={props.value}
        placeholder={props.required ? undefined : 'No limit'}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${props.id}-error` : undefined}
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.unit ? <span aria-hidden="true">{props.unit}</span> : null}
      {props.error ? (
        <span className="xp-error" id={`${props.id}-error`} role="alert">
          {props.error}
        </span>
      ) : null}
    </div>
  );
}

/** The id part of each number of the total, for its error line. */
const FIELD_ID: Record<string, string> = {
  perDay: 'perDay',
  perMonth: 'perMonth',
  minSecondsBetween: 'pause',
  breakCount: 'breakCount',
  breakMinutes: 'breakMinutes',
};

/** A number inside the sentence of the total. */
function SentenceBox(props: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error: string | undefined;
  onChange: (v: string) => void;
}): JSX.Element {
  return (
    <input
      id={props.id}
      className="xp-sentence-box"
      type="text"
      inputMode="numeric"
      aria-label={props.label}
      value={props.value}
      placeholder={props.placeholder}
      size={Math.max(2, props.value.length, props.placeholder?.length ?? 0) + 1}
      aria-invalid={props.error ? true : undefined}
      aria-describedby={props.error ? `${props.id}-error` : undefined}
      autoComplete="off"
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

/** Beside the total: what the rule as typed means for today, before it is saved. */
function PaceAside(props: { rule: LimitValues; used: number }): JSX.Element | null {
  const pace = dayPace(props.rule, props.used);
  if (pace.left === null) return null;
  const perDay = props.rule.perDay ?? 0;
  const rest = props.rule.breakAfter;
  return (
    <aside className="xp-pace" aria-labelledby="xp-pace-title">
      <h4 id="xp-pace-title">What this means today</h4>
      <div className="xp-pace-count">
        <span>{props.used} used</span>
        <span>{pace.left} left</span>
      </div>
      {pace.cells ? (
        <div
          className="xp-pace-cells"
          role="img"
          aria-label={`${Math.min(props.used, perDay)} of ${perDay} used today`}
          style={{ gridTemplateColumns: `repeat(${pace.cells.length}, minmax(0, 1fr))` }}
        >
          {pace.cells.map((cell, i) => (
            <span
              key={i}
              data-used={cell.used ? '' : undefined}
              data-rest={cell.restAfter ? '' : undefined}
            />
          ))}
        </div>
      ) : null}
      {rest && pace.cells ? (
        <p className="hint">
          The line after every {rest.count} is a rest of {rest.minutes} minutes.
        </p>
      ) : null}
      <ul>
        <li>
          {pace.left === 0
            ? 'Nothing more goes out today.'
            : `The ${pace.left} left take at least ${durationWords(pace.leftSeconds ?? 0)}${
                pace.restsLeft > 0
                  ? `, ${pace.restsLeft === 1 ? 'one rest' : `${pace.restsLeft} rests`} included`
                  : ''
              }.`}
        </li>
        <li>
          A whole day of {perDay} takes at least {durationWords(pace.daySeconds ?? 0)}.
        </li>
      </ul>
      <p className="hint">Change a number and this changes with it, before you save.</p>
    </aside>
  );
}

function LimitRow(props: {
  expertId: string;
  limit: LimitView;
  total?: boolean;
  saved: string | null;
  onSaved: (text: string | null) => void;
  onPage: (page: ExpertPage) => void;
}): JSX.Element {
  const { expertId, limit, total } = props;
  const key = `${expertId}-${limit.effect}`;
  const [draft, setDraft] = useState<LimitDraft>(() => limitDraft(limit.rule));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    { kind: 'save'; values: LimitValues; changes: LimitChange[] } | { kind: 'reset' } | null
  >(null);

  const has = (c: LimitControl): boolean => limit.controls.includes(c);
  const set = (patch: Partial<LimitDraft>): void => {
    setDraft((d) => ({ ...d, ...patch }));
    // A field the owner has just changed no longer shows its old error.
    setErrors((e) => {
      const keys = Object.keys(patch).filter((k) => k in e);
      if (keys.length === 0) return e;
      const next = { ...e };
      for (const k of keys) delete next[k];
      return next;
    });
    props.onSaved(null);
  };

  const converted = limitValues(limit.rule, draft, limit.controls);
  const suggestion = limit.suggestion;
  // While a suggestion applies it is the rule in force, not `limit.rule`.
  const showSuggestion = suggestionApplies(limit);
  const inForce = ruleInForce(limit);
  const changed = converted.ok ? !sameRule(converted.values, limit.rule) : true;
  // The owner may deliberately keep the starting rule while a suggestion applies.
  const canSave = changed || showSuggestion;

  const persist = async (values: LimitValues): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      const page = await saveExpertLimit(expertId, limit.effect, values);
      props.onPage(page);
      props.onSaved('Saved.');
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const onSave = (): void => {
    if (!converted.ok) {
      setErrors(converted.errors);
      return;
    }
    const missing = total ? checkTotal(converted.values) : {};
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      return;
    }
    setErrors({});
    const changes = loosenings(inForce, converted.values);
    if (changes.length > 0) setConfirm({ kind: 'save', values: converted.values, changes });
    else void persist(converted.values);
  };

  const reset = async (): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      props.onPage(await resetExpertLimit(expertId, limit.effect));
      props.onSaved('Back to the starting rule.');
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const money = draft.currency;
  const headingId = `${key}-h`;
  // The total reads as one sentence with the numbers inside it.
  const sentence = total === true && has('perDay') && has('minSecondsBetween') && has('breakAfter');

  return (
    <section className="xp-limit" aria-labelledby={headingId}>
      <div className="xp-limit-top">
        <h3 id={headingId}>{total ? 'Total for all experts' : limit.label}</h3>
        <div className="xp-seg" role="radiogroup" aria-label={`${limit.label}: how it acts`}>
          {MODES.map((m) => (
            <label key={m.value}>
              <input
                type="radio"
                name={`${key}-mode`}
                value={m.value}
                checked={draft.mode === m.value}
                onChange={() => set({ mode: m.value })}
              />
              <span>{m.label}</span>
            </label>
          ))}
        </div>
      </div>
      {total ? (
        <p className="xp-note">
          <Icon name="info" size="sm" />
          This rule covers the outgoing actions of all experts together.
        </p>
      ) : null}
      {sentence ? null : <LimitUsage limit={limit} />}
      {sentence ? (
        <div className="xp-total">
          <div className="xp-total-form">
            <p className="xp-sentence">
              Your clone may take up to{' '}
              <SentenceBox
                id={`${key}-perDay`}
                label="Actions each day"
                value={draft.perDay}
                error={errors['perDay']}
                onChange={(v) => set({ perDay: v })}
              />{' '}
              outgoing actions a day
              {has('perMonth') ? (
                <>
                  {' '}
                  and{' '}
                  <SentenceBox
                    id={`${key}-perMonth`}
                    label="Actions each month"
                    value={draft.perMonth}
                    placeholder="any"
                    error={errors['perMonth']}
                    onChange={(v) => set({ perMonth: v })}
                  />{' '}
                  a month
                </>
              ) : null}
              , waits{' '}
              <SentenceBox
                id={`${key}-pause`}
                label="Seconds between two actions"
                value={draft.minSecondsBetween}
                error={errors['minSecondsBetween']}
                onChange={(v) => set({ minSecondsBetween: v })}
              />{' '}
              seconds between two, and rests{' '}
              <SentenceBox
                id={`${key}-breakMinutes`}
                label="Minutes of rest"
                value={draft.breakMinutes}
                error={errors['breakMinutes']}
                onChange={(v) => set({ breakMinutes: v })}
              />{' '}
              minutes after{' '}
              <SentenceBox
                id={`${key}-breakCount`}
                label="Actions in a row before a rest"
                value={draft.breakCount}
                error={errors['breakCount']}
                onChange={(v) => set({ breakCount: v })}
              />{' '}
              in a row.
            </p>
            {Object.entries(errors).length > 0 ? (
              <ul className="xp-sentence-errors" role="alert">
                {Object.entries(errors).map(([field, message]) => (
                  <li key={field} id={`${key}-${FIELD_ID[field] ?? field}-error`}>
                    {message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <PaceAside rule={converted.ok ? converted.values : inForce} used={limit.used.today} />
        </div>
      ) : null}
      {sentence ? null : (
        <div className="xp-controls">
          {has('perDay') ? (
            <NumberBox
              id={`${key}-perDay`}
              required={total}
              label="Each day"
              value={draft.perDay}
              error={errors['perDay']}
              onChange={(v) => set({ perDay: v })}
            />
          ) : null}
          {has('perMonth') ? (
            <NumberBox
              id={`${key}-perMonth`}
              label="Each month"
              value={draft.perMonth}
              error={errors['perMonth']}
              onChange={(v) => set({ perMonth: v })}
            />
          ) : null}
          {has('minSecondsBetween') ? (
            <NumberBox
              id={`${key}-pause`}
              required={total}
              label="Pause between two"
              unit="seconds"
              value={draft.minSecondsBetween}
              error={errors['minSecondsBetween']}
              onChange={(v) => set({ minSecondsBetween: v })}
            />
          ) : null}
          {has('breakAfter') ? (
            <>
              <NumberBox
                id={`${key}-breakCount`}
                required={total}
                label="Rest after"
                unit="in a row"
                value={draft.breakCount}
                error={errors['breakCount']}
                onChange={(v) => set({ breakCount: v })}
              />
              <NumberBox
                id={`${key}-breakMinutes`}
                required={total}
                label="Rest for"
                unit="minutes"
                value={draft.breakMinutes}
                error={errors['breakMinutes']}
                onChange={(v) => set({ breakMinutes: v })}
              />
            </>
          ) : null}
          {has('money') ? (
            <>
              <div className="xp-num">
                <label htmlFor={`${key}-currency`}>Currency</label>
                <input
                  id={`${key}-currency`}
                  className="xp-code"
                  type="text"
                  maxLength={3}
                  value={draft.currency}
                  aria-invalid={errors['currency'] ? true : undefined}
                  autoComplete="off"
                  onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
                />
                {errors['currency'] ? (
                  <span className="xp-error" role="alert">
                    {errors['currency']}
                  </span>
                ) : null}
              </div>
              <NumberBox
                money
                id={`${key}-moneyPerAction`}
                label="Each purchase"
                unit={money}
                value={draft.moneyPerAction}
                error={errors['moneyPerAction']}
                onChange={(v) => set({ moneyPerAction: v })}
              />
              <NumberBox
                money
                id={`${key}-moneyPerDay`}
                label="Each day"
                unit={money}
                value={draft.moneyPerDay}
                error={errors['moneyPerDay']}
                onChange={(v) => set({ moneyPerDay: v })}
              />
              <NumberBox
                money
                id={`${key}-moneyPerMonth`}
                label="Each month"
                unit={money}
                value={draft.moneyPerMonth}
                error={errors['moneyPerMonth']}
                onChange={(v) => set({ moneyPerMonth: v })}
              />
            </>
          ) : null}
        </div>
      )}
      {has('sites') ? (
        <div className="xp-sub">
          <h4>Websites</h4>
          <p className="hint">The websites it may use alone. Empty means any website.</p>
          <ListControl
            id={`${key}-sites`}
            label="Websites"
            items={draft.sites}
            onChange={(sites) => set({ sites })}
          />
        </div>
      ) : null}
      {has('recipients') ? (
        <div className="xp-sub">
          <h4>Recipients</h4>
          <p className="hint">Who it may write to or share with alone. Empty means anyone.</p>
          <ListControl
            id={`${key}-recipients`}
            label="Recipients"
            items={draft.recipients}
            onChange={(recipients) => set({ recipients })}
          />
        </div>
      ) : null}
      {showSuggestion && suggestion ? (
        <div className="xp-suggest">
          <p>
            <strong>The expert suggests a stricter rule</strong> that applies until you set your
            own. It acts as if this were your rule.
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setDraft(limitDraft(suggestion, draft.currency));
              props.onSaved(null);
            }}
          >
            Use it as my rule
          </button>
        </div>
      ) : null}
      <p className="xp-source">{SOURCE[limit.from]}</p>
      <div className="xp-actions">
        <button type="button" className="btn primary" disabled={busy || !canSave} onClick={onSave}>
          Save
        </button>
        <button
          type="button"
          className="btn quiet"
          disabled={busy || limit.from === 'start'}
          onClick={() => setConfirm({ kind: 'reset' })}
        >
          Back to the start
        </button>
        <span className="notice" role="status">
          {props.saved ?? ''}
        </span>
      </div>
      {problem ? (
        <p className="error-block" role="alert">
          {problem}
        </p>
      ) : null}
      {confirm ? (
        <ConfirmLoosen
          title={limit.label}
          busy={busy}
          changes={confirm.kind === 'save' ? confirm.changes : null}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void (confirm.kind === 'save' ? persist(confirm.values) : reset())}
        />
      ) : null}
    </section>
  );
}

/** The one confirming click for a rule that gives more room. Shows old and new. */
function ConfirmLoosen(props: {
  title: string;
  /** Null for going back to the start. */
  changes: LimitChange[] | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="xp-dialog"
      aria-labelledby="xp-confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onCancel();
      }}
    >
      <div className="xp-review">
        <h2 id="xp-confirm-title">Give it more room?</h2>
        <p className="muted">{props.title}</p>
        {props.changes ? (
          props.changes.map((c) => (
            <div key={c.label} className="xp-delta">
              <div>
                <span className="muted">{c.label}, now</span>
                <b>{c.from}</b>
              </div>
              <span aria-hidden="true" className="xp-arrow">
                {'\u2192'}
              </span>
              <div>
                <span className="muted">New</span>
                <b>{c.to}</b>
              </div>
              <p className="xp-delta-effect">{c.effect}</p>
            </div>
          ))
        ) : (
          <p>This goes back to the starting rule. That may allow more than your rule does now.</p>
        )}
        <div className="xp-actions">
          <button
            type="button"
            className="btn primary"
            disabled={props.busy}
            onClick={props.onConfirm}
          >
            {props.changes ? 'Allow more' : 'Go back to the start'}
          </button>
          <button type="button" className="btn" onClick={props.onCancel}>
            Keep my rule
          </button>
        </div>
      </div>
    </dialog>
  );
}
