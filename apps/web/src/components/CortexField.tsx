import type { JSX } from 'react';
import type { ExpertSummary } from '@alter-ego/shared';
import { hashFor } from '../core/navigation';
import { LivingCore } from '../core/LivingCore';
import { expertHash } from '../experts/route';
import type { CoreSnapshot } from './cortexState';
import { Icon } from './Icon';
import { MAX_SPOTS, pathTo, spotsFor, STAGE_H, STAGE_W } from './orbit';

type Signal = 'tool' | 'error' | null;

interface CortexFieldProps {
  snapshot: CoreSnapshot;
  experts: readonly ExpertSummary[];
}

/** One short line under the name of an expert; null when there is nothing to say. */
function statusOf(expert: ExpertSummary, signal: Signal, words: string | null): string | null {
  if (signal === 'error') return 'Problem';
  if (expert.running > 0) return words ?? 'Working';
  if (expert.waiting + expert.unclear > 0) return 'Needs you';
  return expert.on ? null : 'Off';
}

/**
 * The large living core with the installed experts around it. A pathway lights
 * only while that expert really uses a tool.
 */
export function CortexField({ snapshot, experts }: CortexFieldProps): JSX.Element {
  const { tool } = snapshot;
  const isTool = tool.kind === 'tool-call' || tool.kind === 'tool-result';
  const tooMany = experts.length > MAX_SPOTS;
  const shown = tooMany ? experts.slice(0, MAX_SPOTS - 1) : experts;
  const spots = spotsFor(shown.length + (tooMany ? 1 : 0));
  const signalFor = (expert: ExpertSummary): Signal => {
    if (expert.running === 0) return null;
    if (tool.kind === 'error') return 'error';
    return isTool ? 'tool' : null;
  };
  const place = (index: number): { left: string; top: string } => {
    const [x, y] = spots[index] ?? [0, 0];
    return { left: `${(x / STAGE_W) * 100}%`, top: `${(y / STAGE_H) * 100}%` };
  };

  return (
    <section className="core cortex-field" data-mood={snapshot.mood} aria-label="Your clone">
      <div className="orbit-stage">
        <svg
          className="orbit-paths"
          viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
          aria-hidden="true"
          focusable={false}
          preserveAspectRatio="xMidYMid meet"
        >
          {spots.map((spot, index) => {
            const expert = shown[index];
            const signal = expert ? signalFor(expert) : null;
            return (
              <g key={expert?.id ?? 'all'}>
                <path className="domain-path" d={pathTo(spot)} data-signal={signal ?? undefined} />
                {signal === 'tool' && (
                  <path
                    // A new key restarts the pulse for every new tool event.
                    key={`${tool.kind}-${tool.detail}`}
                    className={`event-trace${tool.kind === 'tool-result' ? ' return' : ''}`}
                    pathLength={1}
                    d={pathTo(spot)}
                  />
                )}
              </g>
            );
          })}
        </svg>
        <LivingCore mood={snapshot.mood} size="large" className="orbit-core" />
        <nav className="orbit-nav" aria-label="Experts">
          {shown.map((expert, index) => {
            const signal = signalFor(expert);
            const status = statusOf(expert, signal, snapshot.toolWords);
            return (
              <a
                key={expert.id}
                className="orbit-link"
                data-signal={signal ?? undefined}
                data-off={expert.on ? undefined : ''}
                href={expertHash(expert.id)}
                style={place(index)}
              >
                <Icon name={expert.icon} />
                <span className="node-label">
                  {expert.name}
                  {status !== null && <span className="node-status">{status}</span>}
                </span>
              </a>
            );
          })}
          {tooMany && (
            <a className="orbit-link" href={expertHash(null)} style={place(shown.length)}>
              <Icon name="tool" />
              <span className="node-label">All experts</span>
            </a>
          )}
        </nav>
      </div>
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
