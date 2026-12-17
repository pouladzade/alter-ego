import type { ScreenId } from './core/navigation';

export type SectionId = ScreenId;

export interface Section {
  id: SectionId;
  label: string;
  description: string;
}

/** The heading and one-line description of every screen. The experts area writes its own. */
export const SECTIONS: readonly Section[] = [
  {
    id: 'agent',
    label: 'Agent board',
    description: 'Queue, limits, and live status for the browser agent.',
  },
  {
    id: 'chat',
    label: 'Chat',
    description:
      'One conversation entry point for questions, directions, and structured clarifications.',
  },
  {
    id: 'experts',
    label: 'Experts',
    description: 'The installed experts and what each one may do.',
  },
  {
    id: 'memory',
    label: 'Memory',
    description: 'Browse and correct claims with review state and supersession history.',
  },
  {
    id: 'documents',
    label: 'Documents',
    description: 'Vault intake, extraction, and retrieval over rebuildable search indexes.',
  },
  {
    id: 'cases',
    label: 'Cases',
    description: 'Goals and domain cases with state, progress, and pause/stop controls.',
  },
  {
    id: 'mail-jobs',
    label: 'Mail & Jobs',
    description: 'Mail and job results the browser agent actually retrieved.',
  },
  {
    id: 'approvals',
    label: 'Approvals',
    description: 'Review exact payloads before any external effect is dispatched.',
  },
  {
    id: 'grants',
    label: 'Grants',
    description: 'Scoped read/process/disclose/act authority for runs, agents, and cases.',
  },
  {
    id: 'activity',
    label: 'Activity',
    description: 'A timeline of runs, actions, disclosures, and usage accounting.',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Accounts, provider authentication, backups, and diagnostics.',
  },
];
