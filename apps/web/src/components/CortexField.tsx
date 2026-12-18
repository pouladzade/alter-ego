import { useState, type JSX } from 'react';
import { stopRunner } from '../api/agent';
import { useCore } from '../core/CoreContext';
import { hashFor } from '../core/navigation';
import { LivingCore } from '../core/LivingCore';
import type { CoreSnapshot } from './cortexState';

/** The large living core, and in words what the clone does right now. */
export function CortexField({ snapshot }: { snapshot: CoreSnapshot }): JSX.Element {
  const { runner, refresh } = useCore();
  const [stopping, setStopping] = useState(false);
  const running = runner !== null && runner.state !== 'idle' && runner.state !== 'stopping';
  const onStop = (): void => {
    setStopping(true);
    void stopRunner()
      .then(refresh)
      .finally(() => setStopping(false));
  };
  return (
    <section className="core cortex-field" data-mood={snapshot.mood} aria-label="Your clone">
      <LivingCore mood={snapshot.mood} size="large" className="home-core" />
      <div className="core-readout">
        <div role="status" aria-live="polite">
          <h2>{snapshot.label}</h2>
          <p>{snapshot.detail}</p>
        </div>
        {snapshot.waiting !== null && snapshot.waiting > 0 ? (
          <a className="btn" href={hashFor('approvals')}>
            See what needs you
          </a>
        ) : running || snapshot.mood === 'working' || snapshot.mood === 'thinking' ? (
          <div className="core-actions">
            <a className="btn" href={hashFor('tasks')}>
              Watch every step
            </a>
            {running && (
              <button
                type="button"
                className="btn danger-outline"
                disabled={stopping}
                onClick={onStop}
                data-tip="Stop the work now. Nothing is asked first; what was sent stays sent."
              >
                {stopping ? 'Stopping…' : 'Stop'}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
