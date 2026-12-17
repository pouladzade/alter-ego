import type { JSX } from 'react';
import { hashFor } from '../core/navigation';
import { LivingCore } from '../core/LivingCore';
import type { CoreSnapshot } from './cortexState';

/** The large living core, and in words what the clone does right now. */
export function CortexField({ snapshot }: { snapshot: CoreSnapshot }): JSX.Element {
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
        ) : snapshot.mood === 'working' || snapshot.mood === 'thinking' ? (
          <a className="btn quiet" href={hashFor('tasks')}>
            See every step
          </a>
        ) : null}
      </div>
    </section>
  );
}
