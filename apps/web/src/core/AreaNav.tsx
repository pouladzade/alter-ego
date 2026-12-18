import type { JSX } from 'react';
import { SECTIONS } from '../sections';
import { HISTORY_SCREENS, hashFor } from './navigation';
import type { Route } from './navigation';

/**
 * The tabs of History, the one place for the records of what happened: tasks,
 * activity, the log and problems. Every other place has its own link in the rail.
 */
export function ScreenBar({ route }: { route: Route }): JSX.Element | null {
  if (!HISTORY_SCREENS.includes(route.screen)) return null;
  return (
    <nav className="screen-bar" aria-label="History">
      {HISTORY_SCREENS.map((id) => (
        <a key={id} href={hashFor(id)} aria-current={route.screen === id ? 'page' : undefined}>
          {SECTIONS.find((section) => section.id === id)?.label ?? id}
        </a>
      ))}
    </nav>
  );
}
