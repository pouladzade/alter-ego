import { useState } from 'react';
import type { JSX } from 'react';
import type { ModelChoice, ModelsView } from '@alter-ego/shared';
import { fetchExperts } from '../api/experts';
import { chooseModels, fetchModels } from '../api/models';
import { errorText, useLoad } from '../experts/useLoad';
import { loginText, modelName, withExpert } from './modelText';

/** Which model the chat and the experts use, and through which login. */
export function ModelSettings(): JSX.Element {
  const { result, reload, set } = useLoad(fetchModels, 'models');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = (choice: ModelChoice): void => {
    setSaving(true);
    chooseModels(choice)
      .then(
        (next) => {
          set(next);
          setProblem(null);
        },
        (error: unknown) => setProblem(errorText(error)),
      )
      .finally(() => setSaving(false));
  };
  return (
    <section className="panel" aria-labelledby="model-settings">
      <h3 id="model-settings">Model and account</h3>
      {result.state === 'loading' ? <p className="muted">Asking Claude Code…</p> : null}
      {result.state === 'error' ? (
        <p className="error" role="alert">
          {result.message}
        </p>
      ) : null}
      {result.state === 'ready' ? (
        <>
          <Login view={result.data} onRetry={reload} />
          <Choices view={result.data} saving={saving} onSave={save} />
        </>
      ) : null}
      {problem === null ? null : (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

function Login({ view, onRetry }: { view: ModelsView; onRetry: () => void }): JSX.Element {
  const { text, problem } = loginText(view);
  return (
    <>
      <p className={problem ? 'error' : 'muted'} role={problem ? 'alert' : undefined}>
        {text}
      </p>
      {problem ? (
        <button type="button" className="btn" onClick={onRetry}>
          Check again
        </button>
      ) : null}
      {view.keyIgnored ? (
        <p className="muted">
          There is also an API key where the app was started. The app does not use it.
        </p>
      ) : null}
    </>
  );
}

interface ChoicesProps {
  view: ModelsView;
  saving: boolean;
  onSave: (choice: ModelChoice) => void;
}

function Choices({ view, saving, onSave }: ChoicesProps): JSX.Element {
  const { chosen } = view;
  const experts = useLoad(fetchExperts, 'model-experts').result;
  const standard = `Standard (${modelName(view, view.standard)})`;
  const forAll = modelName(view, chosen.experts ?? view.standard);
  return (
    <>
      <div className="model-choices">
        <ModelSelect
          id="model-chat"
          label="Conversation"
          view={view}
          value={chosen.chat}
          none={standard}
          disabled={saving}
          onChange={(chat) => onSave({ ...chosen, chat })}
        />
        <ModelSelect
          id="model-experts"
          label="All experts"
          view={view}
          value={chosen.experts}
          none={standard}
          disabled={saving}
          onChange={(model) => onSave({ ...chosen, experts: model })}
        />
      </div>
      <p className="muted">
        Holds from the next message and the next task. Larger models use up your subscription
        faster.
      </p>
      {experts.state === 'ready' && experts.data.length > 0 ? (
        <details open={Object.keys(chosen.each).length > 0}>
          <summary>A different model for one expert</summary>
          <div className="model-choices">
            {experts.data.map((expert) => (
              <ModelSelect
                key={expert.id}
                id={`model-expert-${expert.id}`}
                label={expert.name}
                view={view}
                value={chosen.each[expert.id] ?? null}
                none={`Same as all experts (${forAll})`}
                disabled={saving}
                onChange={(model) => onSave(withExpert(chosen, expert.id, model))}
              />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}

interface ModelSelectProps {
  id: string;
  label: string;
  view: ModelsView;
  value: string | null;
  /** What it says when nothing is chosen. */
  none: string;
  disabled: boolean;
  onChange: (model: string | null) => void;
}

function ModelSelect(props: ModelSelectProps): JSX.Element {
  const { id, label, view, value, none, disabled, onChange } = props;
  const row = (m: { id: string; name: string }): JSX.Element => (
    <option key={m.id} value={m.id}>
      {m.name}
    </option>
  );
  const gone = value !== null && !view.models.some((m) => m.id === value);
  const older = view.models.filter((m) => m.older);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      >
        <option value="">{none}</option>
        {gone ? row({ id: value, name: `${value} (not offered now)` }) : null}
        {view.models.filter((m) => !m.older).map(row)}
        {older.length > 0 ? <optgroup label="Older">{older.map(row)}</optgroup> : null}
      </select>
      {value === null || gone ? null : (
        <span className="hint">{view.models.find((m) => m.id === value)?.description}</span>
      )}
    </div>
  );
}
