export const EXPERT_TABS = [
  'start',
  'results',
  'role',
  'rules',
  'limits',
  'settings',
  'reports',
  'permissions',
  'activity',
  'file',
] as const;
export type ExpertTab = (typeof EXPERT_TABS)[number];

/** The page for a new role; no expert can have this id. */
export const NEW_ROLE = 'new';
/** The page for installing an expert file; no expert can have this id. */
export const INSTALL = 'install';

export interface ExpertRoute {
  /** Null shows the list. */
  id: string | null;
  tab: ExpertTab;
}

export function isExpertTab(value: string | undefined): value is ExpertTab {
  return EXPERT_TABS.some((tab) => tab === value);
}

/** Reads `#/experts/<id>/<tab>`; anything else is the list. */
export function parseExpertHash(hash: string): ExpertRoute {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] !== 'experts' || !parts[1]) return { id: null, tab: 'start' };
  let id: string;
  try {
    id = decodeURIComponent(parts[1]);
  } catch {
    return { id: null, tab: 'start' };
  }
  const tab = parts[2];
  return { id, tab: isExpertTab(tab) ? tab : 'start' };
}

export function expertHash(id: string | null, tab?: ExpertTab): string {
  if (id === null) return '#/experts';
  return `#/experts/${encodeURIComponent(id)}${tab ? `/${tab}` : ''}`;
}

/** The five places of an expert's page; each shows one or more of its tabs, one after the other. */
export const TAB_GROUPS = [
  { id: 'work', label: 'Work', tabs: ['start', 'activity'] },
  { id: 'results', label: 'Results', tabs: ['results', 'reports'] },
  { id: 'rules', label: 'Rules and limits', tabs: ['role', 'rules', 'limits', 'permissions'] },
  { id: 'settings', label: 'Settings', tabs: ['settings'] },
  { id: 'file', label: 'Expert file', tabs: ['file'] },
] as const satisfies readonly { id: string; label: string; tabs: readonly ExpertTab[] }[];

export interface ShownGroup {
  id: (typeof TAB_GROUPS)[number]['id'];
  label: string;
  /** The tabs of the group this expert has, in order; the first one opens the group. */
  tabs: ExpertTab[];
}

/** The groups with at least one tab this expert has, and the one that holds `current`. */
export function shownGroups(
  available: readonly ExpertTab[],
  current: ExpertTab,
): { groups: ShownGroup[]; open: ShownGroup | undefined } {
  const groups = TAB_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    tabs: g.tabs.filter((t: ExpertTab) => available.includes(t)),
  })).filter((g) => g.tabs.length > 0);
  const open = groups.find((g) => g.tabs.includes(current)) ?? groups[0];
  return { groups, open };
}
