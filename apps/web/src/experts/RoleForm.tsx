import { useState, type JSX } from 'react';
import type { ExpertPage, RoleDefinition, RoleEffect } from '@alter-ego/shared';
import { changeRole, createRole, removeRole } from '../api/experts';
import { Icon } from '../components/Icon';
import { useCore } from '../core/CoreContext';
import { Failure } from './ExpertTabs';
import { EMPTY_ROLE, roleDraft, toRole, type RoleDraft, type RoleField } from './role';
import { expertHash } from './route';
import { errorText } from './useLoad';

const MAY: { value: RoleEffect; label: string; hint: string }[] = [
  { value: 'communicate', label: 'Contact people', hint: 'Messages, invitations, replies' },
  { value: 'submit', label: 'Send forms', hint: 'Applications, requests, sign-ups' },
  { value: 'publish', label: 'Post in public', hint: 'Posts, comments, likes' },
];

/** The page behind "New role". */
export function NewRole(): JSX.Element {
  const { refresh } = useCore();
  return (
    <>
      <header className="screen-head">
        <h1 className="screen-title">New role</h1>
        <p className="screen-lede">
          Tell your clone what it is responsible for. It gets its own page, with limits and rules.
        </p>
      </header>
      <RoleForm
        start={EMPTY_ROLE}
        action="Create role"
        save={createRole}
        onSaved={(page) => {
          void refresh();
          window.location.hash = expertHash(page.expert.id, 'start');
        }}
      />
    </>
  );
}

/** The Role tab of a role the owner made. */
export function RoleTab(props: {
  id: string;
  role: RoleDefinition;
  onPage: (page: ExpertPage) => void;
}): JSX.Element {
  const { refresh } = useCore();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = async (): Promise<void> => {
    try {
      await removeRole(props.id);
      await refresh();
      window.location.hash = expertHash(null);
    } catch (error) {
      setProblem(errorText(error));
    }
  };
  return (
    <>
      <RoleForm
        key={JSON.stringify(props.role)}
        start={roleDraft(props.role)}
        action="Save role"
        save={(role) => changeRole(props.id, role)}
        onSaved={(page) => {
          void refresh();
          props.onPage(page);
        }}
      />
      <div className="xp-actions xp-remove">
        {asking ? (
          <>
            <span>Remove this role? Its waiting tasks are cancelled. The history stays.</span>
            <button type="button" className="btn danger" onClick={() => void remove()}>
              Remove role
            </button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setAsking(true)}>
            Remove this role
          </button>
        )}
      </div>
      {problem ? <Failure message={problem} /> : null}
    </>
  );
}

function RoleForm(props: {
  start: RoleDraft;
  action: string;
  save: (role: RoleDefinition) => Promise<ExpertPage>;
  onSaved: (page: ExpertPage) => void;
}): JSX.Element {
  const [draft, setDraft] = useState(props.start);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { role, errors } = toRole(draft);
  const change = (part: Partial<RoleDraft>): void => setDraft((now) => ({ ...now, ...part }));
  const acts = draft.may.length > 0;

  const submit = async (): Promise<void> => {
    if (!role) {
      setAttempted(true);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      props.onSaved(await props.save(role));
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const message = (field: RoleField): JSX.Element | null =>
    attempted && errors[field] ? (
      <p className="xp-error" id={`role-${field}-error`} role="alert">
        {errors[field]}
      </p>
    ) : null;
  const state = (field: RoleField) => ({
    'aria-invalid': attempted && errors[field] ? true : undefined,
    'aria-describedby': attempted && errors[field] ? `role-${field}-error` : undefined,
  });

  return (
    <form
      className="xp-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="field xp-field">
        <label htmlFor="role-name">Name</label>
        <input
          id="role-name"
          type="text"
          maxLength={60}
          placeholder="Recruiting contact"
          value={draft.name}
          autoComplete="off"
          {...state('name')}
          onChange={(e) => change({ name: e.target.value })}
        />
        {message('name')}
      </div>
      <div className="field xp-field">
        <label htmlFor="role-duty">What is it responsible for?</label>
        <p className="hint">
          In your own words: its job, how it should work, the tone, what matters to you.
        </p>
        <textarea
          id="role-duty"
          rows={7}
          maxLength={6000}
          placeholder="You keep in touch with recruiters and hiring managers for me. Write short and friendly messages..."
          value={draft.duty}
          {...state('duty')}
          onChange={(e) => change({ duty: e.target.value })}
        />
        {message('duty')}
      </div>
      <div className="field xp-field">
        <label htmlFor="role-sites">Websites</label>
        <p className="hint">One per line. It can open these and no others.</p>
        <textarea
          id="role-sites"
          rows={2}
          placeholder="www.linkedin.com"
          value={draft.sites}
          {...state('sites')}
          onChange={(e) => change({ sites: e.target.value })}
        />
        {message('sites')}
      </div>
      <fieldset className="xp-set">
        <legend>What may it do, besides looking?</legend>
        <div className="xp-choices">
          {MAY.map((option) => (
            <label key={option.value} className="xp-choice">
              <input
                type="checkbox"
                checked={draft.may.includes(option.value)}
                onChange={(e) =>
                  change({
                    may: MAY.map((m) => m.value).filter((value) =>
                      value === option.value ? e.target.checked : draft.may.includes(value),
                    ),
                  })
                }
              />
              <span>
                <strong>{option.label}</strong>
                <span className="muted">{option.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {acts ? null : (
          <p className="notice">With nothing chosen it only looks and tells you what it found.</p>
        )}
      </fieldset>
      {acts ? (
        <>
          <fieldset className="xp-set">
            <legend>How</legend>
            <div className="xp-seg" role="radiogroup" aria-label="How it acts">
              {(
                [
                  ['alone', 'On its own'],
                  ['ask', 'Ask me first'],
                ] as const
              ).map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="role-mode"
                    checked={draft.mode === value}
                    onChange={() => change({ mode: value })}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field xp-field">
            <label htmlFor="role-day">At most per day</label>
            <input
              id="role-day"
              className="xp-short"
              type="number"
              min={1}
              max={500}
              value={draft.perDay}
              {...state('perDay')}
              onChange={(e) => change({ perDay: e.target.value })}
            />
            {message('perDay')}
          </div>
        </>
      ) : null}
      <div className="xp-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          <Icon name="success" size="sm" />
          {props.action}
        </button>
      </div>
      {problem ? <Failure message={problem} /> : null}
    </form>
  );
}
