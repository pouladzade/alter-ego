import type { JSX } from 'react';
import type { CoreSnapshot } from './cortexState';
import { areaForScreen, AREAS, hashForArea } from '../core/navigation';
import type { AreaId } from '../core/navigation';
import { LivingCore } from '../core/LivingCore';
import { Icon } from './Icon';

/** Where each area sits around the core, in a 800 x 500 box. */
const SPOTS: Readonly<Record<AreaId, readonly [number, number]>> = {
  needs: [400, 34],
  experts: [716, 160],
  control: [640, 432],
  knowledge: [160, 432],
  work: [84, 160],
};

const CENTER_X = 400;
const CENTER_Y = 245;
/** The pathways start at the edge of the mesh around the sphere. */
const START_RADIUS = 168;

function pathTo(area: AreaId): string {
  const [x, y] = SPOTS[area];
  const dx = x - CENTER_X;
  const dy = y - CENTER_Y;
  const k = START_RADIUS / Math.hypot(dx, dy);
  const startX = CENTER_X + dx * k;
  const startY = CENTER_Y + dy * k;
  const bendX = CENTER_X + dx * 0.8 - dy * 0.08;
  const bendY = CENTER_Y + dy * 0.8 + dx * 0.08;
  return `M${startX.toFixed(1)} ${startY.toFixed(1)} Q${bendX.toFixed(1)} ${bendY.toFixed(1)} ${x} ${y}`;
}

interface CortexFieldProps {
  snapshot: CoreSnapshot;
  /** The area of the page that is open. */
  current: AreaId;
}

/**
 * The large living core with the five areas around it. Each pathway that
 * lights is a real tool call; nothing is drawn for activity that did not happen.
 */
export function CortexField({ snapshot, current }: CortexFieldProps): JSX.Element {
  const { tool } = snapshot;
  const isTool = tool.kind === 'tool-call' || tool.kind === 'tool-result';
  const errorArea =
    tool.kind === 'error' && tool.domain !== null ? areaForScreen(tool.domain) : null;
  const signalFor = (area: AreaId): 'tool' | 'error' | null => {
    if (isTool && snapshot.pathwayArea === area) return 'tool';
    if (errorArea === area) return 'error';
    return null;
  };

  return (
    <section className="core cortex-field" data-mood={snapshot.mood} aria-label="Agent state">
      <div className="orbit-stage">
        <svg
          className="orbit-paths"
          viewBox="0 0 800 500"
          aria-hidden="true"
          focusable={false}
          preserveAspectRatio="xMidYMid meet"
        >
          {AREAS.map((area) => (
            <path
              key={area.id}
              className="domain-path"
              d={pathTo(area.id)}
              data-area={area.id}
              data-signal={signalFor(area.id) ?? undefined}
            />
          ))}
          {isTool && snapshot.pathwayArea !== null && (
            <path
              // A new key restarts the pulse for every new tool event.
              key={`${tool.kind}-${tool.detail}`}
              className={`event-trace${tool.kind === 'tool-result' ? ' return' : ''}`}
              pathLength={1}
              d={pathTo(snapshot.pathwayArea)}
            />
          )}
        </svg>
        <LivingCore mood={snapshot.mood} size="large" className="orbit-core" />
        <nav className="orbit-nav" aria-label="Areas">
          {[AREAS[AREAS.length - 1], ...AREAS.slice(0, -1)].map((area) => {
            if (!area) return null;
            const signal = signalFor(area.id);
            const showCount =
              area.id === 'needs' && snapshot.waiting !== null && snapshot.waiting > 0;
            const [x, y] = SPOTS[area.id];
            return (
              <a
                key={area.id}
                className="orbit-link"
                data-area={area.id}
                data-signal={signal ?? undefined}
                href={hashForArea(area.id)}
                aria-current={current === area.id ? 'location' : undefined}
                style={{ left: `${x / 8}%`, top: `${y / 5}%` }}
              >
                <Icon name={area.icon} />
                <span className="node-label">
                  {area.label}
                  {signal !== null && (
                    <span className="node-status">
                      {signal === 'error'
                        ? 'Error'
                        : tool.kind === 'tool-result'
                          ? `${snapshot.toolWords ?? 'Using a tool'}, done`
                          : (snapshot.toolWords ?? 'Using a tool')}
                    </span>
                  )}
                </span>
                {showCount && (
                  <span
                    className="count-badge"
                    role="img"
                    aria-label={`${snapshot.waiting} waiting`}
                  >
                    {snapshot.waiting}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
      </div>
      <div className="core-readout" role="status" aria-live="polite">
        <h2>{snapshot.label}</h2>
        <p>{snapshot.detail}</p>
      </div>
    </section>
  );
}
