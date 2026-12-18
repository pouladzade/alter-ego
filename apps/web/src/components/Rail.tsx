import type { JSX } from 'react';
import type { AgentTask, ExpertSummary } from '@alter-ego/shared';
import { expertHash, parseExpertHash } from '../experts/route';
import { hashFor, RAIL } from '../core/navigation';
import type { Route } from '../core/navigation';
import { useHash } from '../core/useRoute';
import { Wordmark } from './Brand';

interface RailProps {
  route: Route;
  experts: readonly ExpertSummary[];
  tasks: readonly AgentTask[] | null;
  /** Things that wait for the owner; null when it cannot be known. */
  waiting: number | null;
  /** On narrow screens the rail is a drawer; null on wide ones. */
  onClose: (() => void) | null;
}

interface Item {
  key: string;
  label: string;
  href: string;
  current: boolean;
  count?: number;
  working?: boolean;
}

/**
 * The left rail: every place of the app in one list. Each installed expert is a
 * place of its own, and an expert at work says so beside its name.
 */
export function Rail({ route, experts, tasks, waiting, onClose }: RailProps): JSX.Element {
  const hash = useHash();
  const openExpert = route.area === 'experts' ? parseExpertHash(hash).id : undefined;
  const busy = new Set(
    (tasks ?? []).filter((t) => t.status === 'running' && t.about).map((t) => t.about?.expert),
  );

  const groups = RAIL.map((group) => {
    const items: Item[] =
      group.id === 'experts'
        ? [
            ...experts.map((e) => ({
              key: `expert-${e.id}`,
              label: e.name,
              href: expertHash(e.id),
              current: openExpert === e.id,
              working: busy.has(e.id),
            })),
            {
              key: 'experts-all',
              label: experts.length > 0 ? 'All experts' : 'Experts',
              href: expertHash(null),
              current: route.area === 'experts' && !experts.some((e) => e.id === openExpert),
            },
          ]
        : group.links.map((link) => ({
            key: link.screen,
            label: link.label,
            href: hashFor(link.screen),
            current: route.area !== 'experts' && link.covers.includes(route.screen),
            ...(link.screen === 'approvals' && waiting !== null && waiting > 0
              ? { count: waiting }
              : {}),
          }));
    return { id: group.id, label: group.label, items };
  });

  return (
    <nav className="rail" aria-label="Main">
      <div className="rail-head">
        <a className="rail-brand" href={hashFor('home')} aria-label="alter-ego, Home">
          <span className="rail-orb" aria-hidden="true" />
          <Wordmark className="rail-wordmark" />
        </a>
        {onClose && (
          <button type="button" className="rail-close" onClick={onClose}>
            Close
          </button>
        )}
      </div>
      {groups.map((group) => (
        <div key={group.id} className="rail-group">
          {group.label && <h2 className="rail-label">{group.label}</h2>}
          <ul>
            {group.items.map((item) => (
              <li key={item.key}>
                <a
                  className="rail-link"
                  href={item.href}
                  aria-current={item.current ? 'page' : undefined}
                  onClick={onClose ?? undefined}
                >
                  <span className="rail-text">{item.label}</span>
                  {item.count !== undefined && (
                    <span className="rail-count" role="img" aria-label={`${item.count} waiting`}>
                      {item.count}
                    </span>
                  )}
                  {item.working && <span className="rail-working">working</span>}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="rail-foot">
        <a
          className="rail-link"
          href={hashFor('settings')}
          aria-current={route.screen === 'settings' ? 'page' : undefined}
          onClick={onClose ?? undefined}
        >
          Settings
        </a>
      </div>
    </nav>
  );
}
