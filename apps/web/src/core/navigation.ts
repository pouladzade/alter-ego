import type { IconName } from '../components/Icon';

/** Every screen the app has behind the five areas. The experts area is one screen with its own pages. */
export type ScreenId =
  | 'home'
  | 'experts'
  | 'memory'
  | 'profile'
  | 'documents'
  | 'cases'
  | 'chat'
  | 'limits'
  | 'rules'
  | 'schedule'
  | 'tasks'
  | 'activity'
  | 'problems'
  | 'log'
  | 'grants'
  | 'settings'
  | 'approvals';

export type AreaId = 'home' | 'experts' | 'knowledge' | 'control' | 'needs';

export interface Area {
  id: AreaId;
  label: string;
  icon: IconName;
  /** The screens of the area; the first one opens with the area. */
  screens: readonly ScreenId[];
}

export const AREAS: readonly Area[] = [
  { id: 'home', label: 'Home', icon: 'autopilot', screens: ['home'] },
  { id: 'experts', label: 'Experts', icon: 'tool', screens: ['experts'] },
  {
    id: 'knowledge',
    label: 'Knowledge',
    icon: 'memory',
    screens: ['memory', 'profile', 'documents', 'cases', 'chat'],
  },
  {
    id: 'control',
    label: 'Control',
    icon: 'limit',
    screens: [
      'limits',
      'rules',
      'schedule',
      'tasks',
      'activity',
      'problems',
      'log',
      'grants',
      'settings',
    ],
  },
  { id: 'needs', label: 'Needs you', icon: 'approval', screens: ['approvals'] },
];

/** One link of the left rail. `covers` lists every screen for which it is the current link. */
export interface RailLink {
  screen: ScreenId;
  label: string;
  covers: readonly ScreenId[];
  /** The help shown beside the link; without it, the screen's own description. */
  tip?: string;
}

/** A group of the left rail. The experts group is filled with the installed experts at run time. */
export interface RailGroup {
  id: 'top' | 'experts' | 'knowledge' | 'control';
  label: string | null;
  links: readonly RailLink[];
}

/** The records of what happened, shown as one place with its own tabs. */
export const HISTORY_SCREENS: readonly ScreenId[] = ['tasks', 'log', 'problems'];

/**
 * Pages of the first version that nothing new feeds: goals and cases, the
 * older chat, the raw audit trail, and data grants for the old draft runs.
 * They are not in the rail; Settings lists them under its technical details,
 * so what is stored in them stays reachable until it has moved.
 */
export const OLDER_SCREENS: readonly ScreenId[] = ['cases', 'chat', 'activity', 'grants'];

const link = (
  screen: ScreenId,
  label: string,
  covers?: readonly ScreenId[],
  tip?: string,
): RailLink => ({ screen, label, covers: covers ?? [screen], ...(tip ? { tip } : {}) });

/**
 * The left rail: every place in one list, so nothing hides behind a second row
 * of tabs. Settings sits at the foot of the rail, outside the groups.
 */
export const RAIL: readonly RailGroup[] = [
  { id: 'top', label: null, links: [link('approvals', 'Needs you'), link('home', 'Home')] },
  { id: 'experts', label: 'Experts', links: [] },
  {
    id: 'knowledge',
    label: 'Knowledge',
    links: [link('memory', 'Memory'), link('profile', 'About you'), link('documents', 'Documents')],
  },
  {
    id: 'control',
    label: 'Control',
    links: [
      link('limits', 'Limits'),
      link('rules', 'Rules'),
      link('schedule', 'Schedule'),
      link(
        'tasks',
        'History',
        HISTORY_SCREENS,
        'What ran and what waits, the full log, and what went wrong: to see what happened and why.',
      ),
    ],
  },
];

export interface Route {
  area: AreaId;
  screen: ScreenId;
  /** The hash is not one of ours; the start page is shown instead. */
  unknown: boolean;
}

const START: Route = { area: 'home', screen: 'home', unknown: false };

function areaOf(id: string): Area | undefined {
  return AREAS.find((area) => area.id === id);
}

/** The area that contains a screen. */
export function areaForScreen(screen: ScreenId): AreaId {
  const found = AREAS.find((area) => area.screens.includes(screen));
  return found ? found.id : 'home';
}

/** The first screen of an area, which opens with the area. */
export function defaultScreen(area: AreaId): ScreenId {
  return areaOf(area)?.screens[0] ?? 'home';
}

/**
 * Reads a location hash such as `#/control/tasks`. An empty hash is the start
 * page; anything that is not an area, or a screen of that area, shows the
 * start page and is marked unknown. Everything behind `#/experts` belongs to
 * the experts area.
 */
export function parseHash(hash: string): Route {
  const trimmed = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (trimmed === '') return START;
  const [first = '', second, ...rest] = trimmed.split('/');
  const area = areaOf(first);
  if (!area) return { ...START, unknown: true };
  if (area.id === 'experts') return { area: 'experts', screen: 'experts', unknown: false };
  if (second === undefined)
    return { area: area.id, screen: defaultScreen(area.id), unknown: false };
  const screen = area.screens.find((id) => id === second);
  if (!screen || rest.length > 0) return { ...START, unknown: true };
  return { area: area.id, screen, unknown: false };
}

/** The hash that opens a screen; the first screen of an area uses the short form. */
export function hashFor(screen: ScreenId): string {
  const area = areaForScreen(screen);
  if (area === 'experts' || defaultScreen(area) === screen) return `#/${area}`;
  return `#/${area}/${screen}`;
}

/** The hash that opens an area. */
export function hashForArea(area: AreaId): string {
  return `#/${area}`;
}

/** Opens a screen through the location hash, so reload and Back work. */
export function navigateTo(screen: ScreenId): void {
  window.location.hash = hashFor(screen);
}
