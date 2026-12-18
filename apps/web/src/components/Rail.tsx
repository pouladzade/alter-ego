import type { JSX } from 'react';
import type { AgentTask, ExpertSummary } from '@alter-ego/shared';
import { expertHash, parseExpertHash } from '../experts/route';
import { hashFor, OLDER_SCREENS, RAIL } from '../core/navigation';
import type { Route } from '../core/navigation';
import { useFoldedGroups } from '../core/railState';
import { useHash } from '../core/useRoute';
import { SECTIONS } from '../sections';
import { Wordmark } from './Brand';
import { Icon } from './Icon';

interface RailProps {
  route: Route;
  experts: readonly ExpertSummary[];
  tasks: readonly AgentTask[] | null;
  /** Things that wait for the owner; null when it cannot be known. */
  waiting: number | null;
  /** On narrow screens the rail is a drawer; null on wide ones. */
  onClose: (() => void) | null;
  /** On wide screens the rail can be hidden; null on narrow ones. */
  onHide: (() => void) | null;
}

export interface RailItem {
  key: string;
  label: string;
  href: string;
  current: boolean;
  /** What the place is for, shown beside the link. */
  tip: string;
  count?: number;
  working?: boolean;
}

/**
 * A folded group still shows the place that is open, so the owner sees where
 * they are, and says in a few words what waits or works inside it.
 */
export function foldedView(items: readonly RailItem[]): {
  visible: RailItem[];
  note: string | null;
} {
  const working = items.filter((item) => item.working).length;
  const waiting = items.reduce((sum, item) => sum + (item.count ?? 0), 0);
  const parts = [
    ...(waiting > 0 ? [`${waiting} waiting`] : []),
    ...(working > 0 ? [`${working} working`] : []),
  ];
  return {
    visible: items.filter((item) => item.current),
    note: parts.length > 0 ? parts.join(', ') : null,
  };
}

const screenTip = (screen: string): string =>
  SECTIONS.find((section) => section.id === screen)?.description ?? '';

/**
 * The left rail: every place of the app in one list. Each installed expert is a
 * place of its own, and an expert at work says so beside its name.
 */
export function Rail({ route, experts, tasks, waiting, onClose, onHide }: RailProps): JSX.Element {
  const hash = useHash();
  const [folded, toggleFolded] = useFoldedGroups();
  const openExpert = route.area === 'experts' ? parseExpertHash(hash).id : undefined;
  const busy = new Set(
    (tasks ?? []).filter((t) => t.status === 'running' && t.about).map((t) => t.about?.expert),
  );

  const groups = RAIL.map((group) => {
    const items: RailItem[] =
      group.id === 'experts'
        ? [
            ...experts.map((e) => ({
              key: `expert-${e.id}`,
              label: e.name,
              href: expertHash(e.id),
              current: openExpert === e.id,
              tip: e.summary,
              working: busy.has(e.id),
            })),
            {
              key: 'experts-all',
              label: experts.length > 0 ? 'All experts' : 'Experts',
              href: expertHash(null),
              current: route.area === 'experts' && !experts.some((e) => e.id === openExpert),
              tip: 'Every installed expert: turn one on or off, install one from a file, or give a new role.',
            },
          ]
        : group.links.map((link) => ({
            key: link.screen,
            label: link.label,
            href: hashFor(link.screen),
            current: route.area !== 'experts' && link.covers.includes(route.screen),
            tip: link.tip ?? screenTip(link.screen),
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
        {onHide && (
          <button
            type="button"
            id="rail-hide"
            className="rail-hide"
            aria-label="Hide the menu"
            data-tip="Hide the menu for more room. The menu button at the top left brings it back."
            onClick={onHide}
          >
            <Icon name="sidebar" />
          </button>
        )}
      </div>
      {groups.map((group) => {
        const isFolded = group.label !== null && folded.has(group.id);
        const { visible, note } = isFolded
          ? foldedView(group.items)
          : { visible: group.items, note: null };
        const listId = `rail-${group.id}`;
        return (
          <div key={group.id} className="rail-group" data-folded={isFolded ? '' : undefined}>
            {group.label && (
              <h2 className="rail-label">
                <button
                  type="button"
                  className="rail-fold"
                  aria-expanded={!isFolded}
                  aria-controls={listId}
                  onClick={() => toggleFolded(group.id)}
                >
                  <Icon name="expand" size="sm" />
                  <span>{group.label}</span>
                  {note && <span className="rail-fold-note">{note}</span>}
                </button>
              </h2>
            )}
            <ul id={listId}>
              {visible.map((item) => (
                <li key={item.key}>
                  <a
                    className="rail-link"
                    href={item.href}
                    aria-current={item.current ? 'page' : undefined}
                    data-tip={item.tip || undefined}
                    data-tip-side="right"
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
        );
      })}
      <div className="rail-foot">
        <a
          className="rail-link"
          href={hashFor('settings')}
          aria-current={
            route.screen === 'settings' || OLDER_SCREENS.includes(route.screen) ? 'page' : undefined
          }
          data-tip={screenTip('settings')}
          data-tip-side="right"
          onClick={onClose ?? undefined}
        >
          Settings
        </a>
      </div>
    </nav>
  );
}
