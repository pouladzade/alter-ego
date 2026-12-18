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
    id: 'home',
    label: 'Home',
    description: 'Talk to your clone, and see what needs you and what got done today.',
  },
  {
    id: 'chat',
    label: 'Earlier chats',
    description:
      'From the first version: the older chat with its own conversations. To talk to your clone, use Home.',
  },
  {
    id: 'experts',
    label: 'Experts',
    description: 'The installed experts and what each one may do.',
  },
  {
    id: 'memory',
    label: 'Memory',
    description: 'What your clone knows, and the place to correct it.',
  },
  {
    id: 'documents',
    label: 'Documents',
    description: 'Files your clone may read and search, such as your CV.',
  },
  {
    id: 'cases',
    label: 'Cases',
    description: 'From the first version: longer goals and cases, with their state and progress.',
  },
  {
    id: 'profile',
    label: 'About you',
    description: 'What your experts may use when they answer for you.',
  },
  {
    id: 'limits',
    label: 'Limits',
    description: 'How much the clone may do on its own. Only you can loosen a limit.',
  },
  {
    id: 'rules',
    label: 'Rules',
    description: 'What your clone must always or never do, in your own words.',
  },
  {
    id: 'schedule',
    label: 'Schedule',
    description: 'What your experts do by themselves, and when.',
  },
  {
    id: 'tasks',
    label: 'Tasks',
    description: 'The work of all experts: what runs now, what waits, and every step.',
  },
  {
    id: 'approvals',
    label: 'Needs you',
    description: 'What waits for your OK, and results only you can check.',
  },
  {
    id: 'grants',
    label: 'Access',
    description:
      'From the first version: who may read or use which of your data, for what, and until when.',
  },
  {
    id: 'activity',
    label: 'Activity',
    description: 'From the first version: the raw record of decisions and case events.',
  },
  {
    id: 'problems',
    label: 'Problems',
    description: 'What went wrong in the app, in this page, and in the work of your experts.',
  },
  {
    id: 'log',
    label: 'Log',
    description: 'Everything the app did and noticed, with how long it took: to find out why.',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Display, model, reports, search, voice, and technical details.',
  },
];
