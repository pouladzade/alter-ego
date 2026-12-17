import { useState } from 'react';
import type { JSX } from 'react';
import { fetchDesktopNotes, setDesktopNotes } from '../api/reports';
import { errorText, useLoad } from '../experts/useLoad';
import { Switch } from './Switch';

/** Whether a note also appears on the desktop when work has ended. */
export function ReportSettings(): JSX.Element {
  const { result, set } = useLoad(fetchDesktopNotes, 'desktop-notes');
  const [problem, setProblem] = useState<string | null>(null);
  const on = result.state === 'ready' && result.data.on;
  const toggle = (): void => {
    setDesktopNotes(!on).then(
      (next) => {
        set(next);
        setProblem(null);
      },
      (error: unknown) => setProblem(errorText(error)),
    );
  };
  return (
    <section className="panel" aria-labelledby="report-settings">
      <h3 id="report-settings">When work is done</h3>
      <p className="muted">
        Your clone always tells you in the conversation on Home. It can also show a short note on
        your desktop, without names or content, even when this page is closed.
      </p>
      <div className="toolbar">
        <span>Note on the desktop</span>
        <Switch
          on={on}
          label="Note on the desktop"
          busy={result.state !== 'ready'}
          onToggle={toggle}
        />
      </div>
      {problem === null ? null : (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
