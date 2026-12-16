import type { IconName } from './components/Icon';

export type SectionId =
  | 'agent'
  | 'chat'
  | 'memory'
  | 'documents'
  | 'cases'
  | 'mail-jobs'
  | 'approvals'
  | 'grants'
  | 'activity'
  | 'settings';

export interface Section {
  id: SectionId;
  label: string;
  description: string;
}

/** Sections without a matching Cortex sprite id render text only. */
export const SECTION_ICONS: Record<SectionId, IconName | undefined> = {
  agent: undefined,
  chat: 'chat',
  memory: 'memory',
  documents: 'document',
  cases: 'case',
  'mail-jobs': 'job',
  approvals: 'approval',
  grants: 'grant',
  activity: 'activity',
  settings: 'settings',
};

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
