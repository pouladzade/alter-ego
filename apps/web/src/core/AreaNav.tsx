import type { JSX } from 'react';
import type { ExpertSummary } from '@alter-ego/shared';
import { Icon } from '../components/Icon';
import { expertHash, parseExpertHash } from '../experts/route';
import { SECTIONS } from '../sections';
import { AREAS, hashFor, hashForArea } from './navigation';
import type { Route } from './navigation';
import { useHash } from './useRoute';

/** The five areas, inside the header. */
export function AreaBar(props: {
  route: Route;
  /** Things that wait for the owner; null when it cannot be known. */
  waiting: number | null;
}): JSX.Element {
  const { route, waiting } = props;
  return (
    <nav className="area-bar" aria-label="Areas">
      {AREAS.map((area) => (
        <a
          key={area.id}
          className="area-link"
          href={hashForArea(area.id)}
          aria-current={route.area === area.id ? 'page' : undefined}
        >
          <Icon name={area.icon} />
          <span>{area.label}</span>
          {area.id === 'needs' && waiting !== null && waiting > 0 && (
            <span className="count-badge" role="img" aria-label={`${waiting} waiting`}>
              {waiting}
            </span>
          )}
        </a>
      ))}
    </nav>
  );
}

/** What is inside the open area: its screens, or one space per installed expert. */
export function ScreenBar(props: {
  route: Route;
  experts: readonly ExpertSummary[];
}): JSX.Element | null {
  const { route, experts } = props;
  const hash = useHash();
  const area = AREAS.find((a) => a.id === route.area);
  const links =
    route.area === 'experts'
      ? [
          { id: 'all', label: 'All experts', href: expertHash(null), open: false },
          ...experts.map((e) => ({
            id: e.id,
            label: e.name,
            href: expertHash(e.id),
            open: parseExpertHash(hash).id === e.id,
          })),
        ].map((link) =>
          link.id === 'all' ? { ...link, open: parseExpertHash(hash).id === null } : link,
        )
      : (area?.screens ?? []).map((id) => ({
          id,
          label: SECTIONS.find((section) => section.id === id)?.label ?? id,
          href: hashFor(id),
          open: route.screen === id,
        }));
  if (links.length < 2) return null;
  return (
    <nav className="screen-bar" aria-label={area?.label ?? 'Screens'}>
      {links.map((link) => (
        <a key={link.id} href={link.href} aria-current={link.open ? 'page' : undefined}>
          {link.label}
        </a>
      ))}
    </nav>
  );
}
