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
