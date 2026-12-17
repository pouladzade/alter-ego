import type { JSX } from 'react';
import { Icon } from '../components/Icon';
import { SECTIONS } from '../sections';
import { AREAS, hashFor, hashForArea } from './navigation';
import type { Route } from './navigation';

interface AreaNavProps {
  route: Route;
  /** Things that wait for the owner; null when it cannot be known. */
  waiting: number | null;
}

/** The five areas, and under them the screens of the open area when it has several. */
export function AreaNav({ route, waiting }: AreaNavProps): JSX.Element {
  const open = AREAS.find((area) => area.id === route.area);
  const screens = open && open.screens.length > 1 ? open.screens : [];
  return (
    <div className="areas">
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
      {screens.length > 0 && (
        <nav className="screen-bar" aria-label={`${open?.label ?? ''} screens`}>
          {screens.map((id) => (
            <a key={id} href={hashFor(id)} aria-current={route.screen === id ? 'page' : undefined}>
              {SECTIONS.find((section) => section.id === id)?.label ?? id}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
