import { useState, type JSX } from 'react';
import { Icon } from '../components/Icon';
import { Failure } from './ExpertTabs';
import { errorText } from './useLoad';

/** A list of rules in plain words. Every change is saved at once. */
export function RulesEditor(props: {
  rules: readonly string[];
  placeholder: string;
  empty: string;
  save: (rules: string[]) => Promise<void>;
}): JSX.Element {
  const { rules } = props;
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [changed, setChanged] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (next: string[], after: () => void): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      await props.save(next);
      after();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="xp-rules">
      {rules.length === 0 ? (
        <p className="empty">{props.empty}</p>
      ) : (
        <ol>
          {rules.map((rule, index) => (
            <li key={`${index}-${rule}`}>
              {editing === index ? (
                <form
                  className="xp-rule-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = changed.trim();
                    if (value === '') return;
                    void save(
                      rules.map((r, i) => (i === index ? value : r)),
                      () => setEditing(null),
                    );
                  }}
                >
                  <input
                    type="text"
                    aria-label="Change this rule"
                    maxLength={500}
                    value={changed}
                    autoFocus
                    onChange={(e) => setChanged(e.target.value)}
                  />
                  <button type="submit" className="btn primary" disabled={busy}>
                    Save
                  </button>
                  <button type="button" className="btn" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <span>{rule}</span>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    aria-label={`Change rule: ${rule}`}
                    onClick={() => {
                      setEditing(index);
                      setChanged(rule);
                    }}
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    aria-label={`Remove rule: ${rule}`}
                    onClick={() =>
                      void save(
                        rules.filter((_, i) => i !== index),
                        () => setEditing(null),
                      )
                    }
                  >
                    Remove
                  </button>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
      <form
        className="xp-rule-form"
        onSubmit={(e) => {
          e.preventDefault();
          const value = text.trim();
          if (value !== '') void save([...rules, value], () => setText(''));
        }}
      >
        <input
          type="text"
          aria-label="New rule"
          maxLength={500}
          placeholder={props.placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn primary" disabled={busy || text.trim() === ''}>
          <Icon name="add" size="sm" />
          Add rule
        </button>
      </form>
      {problem ? <Failure message={problem} /> : null}
    </div>
  );
}
