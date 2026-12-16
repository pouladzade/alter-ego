import { useMemo } from 'react';
import type { JSX } from 'react';
import { generateCortexGeometry } from './cortexGeometry';
import { DOMAINS, DOMAIN_LABELS, type CortexSnapshot, type Domain } from './cortexState';
import { Icon } from './Icon';
import type { IconName } from './Icon';

const DOMAIN_ICONS: Record<Domain, IconName> = {
  memory: 'memory',
  documents: 'document',
  cases: 'case',
  'mail-jobs': 'job',
  approvals: 'approval',
  grants: 'grant',
  activity: 'activity',
  chat: 'chat',
};

const ORBIT_POSITIONS: Record<Domain, { left: string; top: string }> = {
  memory: { left: '50%', top: '11.53846%' },
  documents: { left: '78.28427%', top: '22.80359%' },
  cases: { left: '90%', top: '50%' },
  'mail-jobs': { left: '78.28427%', top: '77.19641%' },
  approvals: { left: '50%', top: '88.46154%' },
  grants: { left: '21.71573%', top: '77.19641%' },
  activity: { left: '10%', top: '50%' },
  chat: { left: '21.71573%', top: '22.80359%' },
};

function domainPath(name: Domain): string {
  const i = DOMAINS.indexOf(name);
  const a = -Math.PI / 2 + (i * Math.PI) / 4;
  const dx = 320 * Math.cos(a);
  const dy = 200 * Math.sin(a);
  const len = Math.hypot(dx, dy);
  return `M ${400 + (157 * dx) / len} ${260 + (157 * dy) / len} L ${400 + dx} ${260 + dy}`;
}

function polyline(points: readonly { x: number; y: number }[]): string {
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
}

interface CortexFieldProps {
  snapshot: CortexSnapshot;
  current: string;
  onNavigate: (domain: Domain) => void;
}

/** The central sphere plus the eight orbit destination links. */
export function CortexField({ snapshot, current, onNavigate }: CortexFieldProps): JSX.Element {
  const geometry = useMemo(() => generateCortexGeometry(), []);

  const isTool = snapshot.kind === 'tool-call' || snapshot.kind === 'tool-result';
  const showTrace = isTool && snapshot.domain !== null;

  const signalFor = (domain: Domain): 'tool' | 'error' | null => {
    if (snapshot.domain !== domain) return null;
    if (isTool) return 'tool';
    if (snapshot.kind === 'error') return 'error';
    return null;
  };

  const readout = readoutFor(snapshot);

  return (
    <section className="core cortex-field" data-state={snapshot.kind} aria-label="Agent state">
      <div className="core-header">
        <h2 aria-hidden="true">Agent board</h2>
      </div>
      <div className="orbit-stage">
        <div className="sphere-canvas">
          <svg viewBox="0 0 800 520" aria-hidden="true" focusable={false} className="cortex-svg">
            <defs>
              <radialGradient id="core-halo">
                <stop offset="0" stopColor="var(--core-halo)" />
                <stop offset="1" stopColor="var(--core-halo)" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle className="halo" cx="400" cy="260" r="220" />
            <ellipse className="orbital-rail" cx="400" cy="260" rx="320" ry="200" />
            <g className="domain-paths">
              {DOMAINS.map((name) => (
                <path
                  key={name}
                  className="domain-path"
                  d={domainPath(name)}
                  data-domain={name}
                  data-signal={signalFor(name) ?? undefined}
                />
              ))}
            </g>
            {showTrace && (
              <path
                className={`event-trace${snapshot.kind === 'tool-result' ? ' return' : ''}`}
                pathLength={1}
                d={snapshot.domain === null ? '' : domainPath(snapshot.domain)}
              />
            )}
            <g className="decorative-mesh">
              {geometry.curves.map((curve, index) => (
                <path key={`curve-${index}`} className="meridian" d={polyline(curve.points)} />
              ))}
              {[false, true].map((front) => (
                <g key={front ? 'front' : 'back'}>
                  {geometry.edges
                    .filter((edge) => edge.z >= 0 === front)
                    .map((edge) => (
                      <line
                        key={`${edge.a.id}-${edge.b.id}`}
                        className={front ? 'mesh-front' : 'mesh-back'}
                        x1={edge.a.x}
                        y1={edge.a.y}
                        x2={edge.b.x}
                        y2={edge.b.y}
                      />
                    ))}
                  {geometry.vertices
                    .filter((vertex) => vertex.z >= 0 === front)
                    .map((vertex) => (
                      <circle
                        key={vertex.id}
                        className={front ? 'vertex-front' : 'vertex-back'}
                        cx={vertex.x}
                        cy={vertex.y}
                        r={1.5 + 1.5 * ((vertex.z + 1) / 2)}
                      />
                    ))}
                </g>
              ))}
            </g>
            <g className="core-rings">
              <circle className="ring main" cx="400" cy="260" r="136" />
              <circle className="ring" cx="400" cy="260" r="145" />
              <circle className="ring outer" cx="400" cy="260" r="157" />
            </g>
          </svg>
        </div>
        <nav className="orbit-nav" aria-label="Cortex destinations">
          {DOMAINS.map((domain) => {
            const signal = signalFor(domain);
            return (
              <a
                key={domain}
                className="orbit-link"
                data-domain={domain}
                data-signal={signal ?? undefined}
                href={`#domain-${domain}`}
                aria-current={current === domain ? 'location' : undefined}
                style={ORBIT_POSITIONS[domain]}
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate(domain);
                }}
              >
                <Icon name={DOMAIN_ICONS[domain]} />
                <span className="node-label">
                  {DOMAIN_LABELS[domain]}
                  {signal !== null && (
                    <span className="node-status">
                      {signal === 'error'
                        ? 'Error'
                        : snapshot.kind === 'tool-result'
                          ? 'Tool result'
                          : 'Tool call'}
                    </span>
                  )}
                </span>
              </a>
            );
          })}
        </nav>
        <div className="core-readout" role="status" aria-live="polite">
          <h2>{readout.title}</h2>
          <p>{readout.description}</p>
        </div>
      </div>
    </section>
  );
}
function readoutFor(snapshot: CortexSnapshot): { title: string; description: string } {
  switch (snapshot.kind) {
    case 'idle':
      return { title: 'Agent idle', description: 'No task running.' };
    case 'stopping':
      return {
        title: 'Stop requested',
        description: 'Waiting for the browser operation to finish.',
      };
    case 'disconnected':
      return {
        title: 'Agent state unavailable',
        description: 'Reconnect to the local service.',
      };
    case 'tool-call':
    case 'tool-result':
    case 'error': {
      const verb =
        snapshot.kind === 'tool-call'
          ? 'Tool call'
          : snapshot.kind === 'tool-result'
            ? 'Tool result'
            : 'Error';
      const description =
        snapshot.domain !== null
          ? `${verb} · ${DOMAIN_LABELS[snapshot.domain]}`
          : snapshot.detail !== ''
            ? snapshot.detail
            : verb;
      return { title: 'Agent running', description };
    }
    case 'running':
      return { title: 'Agent running', description: snapshot.detail };
  }
}
