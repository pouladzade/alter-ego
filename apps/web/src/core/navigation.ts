import type { IconName } from '../components/Icon';

/** Every screen the app has behind the five areas. The experts area is one screen with its own pages. */
export type ScreenId =
  | 'agent'
  | 'chat'
  | 'mail-jobs'
  | 'experts'
  | 'memory'
  | 'documents'
  | 'cases'
  | 'grants'
  | 'activity'
  | 'settings'
  | 'approvals';

export type AreaId = 'work' | 'experts' | 'knowledge' | 'control' | 'needs';

export interface Area {
  id: AreaId;
  label: string;
  icon: IconName;
  /** The screens of the area; the first one opens with the area. */
  screens: readonly ScreenId[];
}

export const AREAS: readonly Area[] = [
  { id: 'work', label: 'Work', icon: 'case', screens: ['agent', 'chat', 'mail-jobs'] },
  { id: 'experts', label: 'Experts', icon: 'tool', screens: ['experts'] },
  {
    id: 'knowledge',
    label: 'Knowledge',
    icon: 'memory',
    screens: ['memory', 'documents', 'cases'],
  },
  { id: 'control', label: 'Control', icon: 'limit', screens: ['grants', 'activity', 'settings'] },
  { id: 'needs', label: 'Needs you', icon: 'approval', screens: ['approvals'] },
];

export interface Route {
  area: AreaId;
  screen: ScreenId;
  /** The hash is not one of ours; the start page is shown instead. */
  unknown: boolean;
}

const START: Route = { area: 'work', screen: 'agent', unknown: false };

function areaOf(id: string): Area | undefined {
  return AREAS.find((area) => area.id === id);
}

/** The area that contains a screen. */
export function areaForScreen(screen: ScreenId): AreaId {
  const found = AREAS.find((area) => area.screens.includes(screen));
  return found ? found.id : 'work';
}

/** The first screen of an area, which opens with the area. */
export function defaultScreen(area: AreaId): ScreenId {
  return areaOf(area)?.screens[0] ?? 'agent';
}

/**
 * Reads a location hash such as `#/work/chat`. An empty hash is the start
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

export const SCREEN_ICONS: Readonly<Record<ScreenId, IconName | undefined>> = {
  agent: undefined,
  chat: 'chat',
  'mail-jobs': 'job',
  experts: 'tool',
  memory: 'memory',
  documents: 'document',
  cases: 'case',
  grants: 'grant',
  activity: 'activity',
  settings: 'settings',
  approvals: 'approval',
};

/** Opens a screen through the location hash, so reload and Back work. */
export function navigateTo(screen: ScreenId): void {
  window.location.hash = hashFor(screen);
}
