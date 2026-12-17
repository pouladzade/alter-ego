import { useCallback, useState } from 'react';
import type { AgentSettings } from '@alter-ego/shared';
import { importAgentProfile, updateAgentSettings } from '../api/agent';
import { useCore } from '../core/CoreContext';
import './agent.css';

/** What every expert may use to answer for the owner. */
export function ProfileView() {
  const { settings, error: readError, refresh } = useCore();
  const [actionError, setActionError] = useState<string | null>(null);
  const error = actionError ?? readError;

  const act = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await work();
        setActionError(null);
        await refresh();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
      }
    },
    [refresh],
  );

  return (
    <div className="cortex-board">
      {error && (
        <p className="ag-banner ag-banner-error" role="alert">
          {error}
        </p>
      )}
      {settings ? (
        <Profile
          settings={settings}
          onSave={(patch) => act(() => updateAgentSettings(patch))}
          onChanged={() => void refresh()}
        />
      ) : (
        error === null && <p className="notice">Loading...</p>
      )}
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
          {reading ? 'Reading…' : 'Add to my answers'}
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
          <label htmlFor="profile-answers">Your answers</label>
          <textarea
            id="profile-answers"
            rows={7}
            placeholder={
              'languages = English fluent, German B1\nlocation = Berlin\nwork permit = Example Work Permit\nhow I sign = Best regards, Ada'
            }
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSaved(false);
            }}
          />
          <span className="ag-help">
            Write it once, one per line. Experts that fill in forms use these answers, and every
            result lists the answers they had to choose themselves.
          </span>
        </div>
        <button type="submit" className="btn primary" disabled={!dirty}>
          {saved && !dirty ? 'Saved' : 'Save'}
        </button>
      </form>
    </div>
  );
}
