import type { AgentTask } from '@alter-ego/shared';

/** What a task asks of the owner, if anything. */
export type Attention =
  | { kind: 'ask'; sentence: string }
  | { kind: 'limit'; sentence: string }
  | { kind: 'blocked'; sentence: string }
  | { kind: 'unclear' }
  | { kind: 'allowed' };

export function attentionOf(task: AgentTask): Attention | null {
  if (task.effectState === 'unknown') return { kind: 'unclear' };
  if (task.status !== 'queued') return null;
  // A block that came after the OK still counts: the OK cannot pass it.
  if (task.approvedAt !== undefined && task.held?.kind !== 'blocked') return { kind: 'allowed' };
  if (task.held) return { kind: task.held.kind, sentence: task.held.sentence };
  return null;
}

/** Tasks a rule holds until the owner says OK. */
export function askingTasks(tasks: readonly AgentTask[] | null): AgentTask[] {
  return tasks === null
    ? []
    : tasks.filter(
        (t) => t.status === 'queued' && t.approvedAt === undefined && t.held?.kind === 'ask',
      );
}

export interface PayloadLine {
  label: string;
  value: string;
}

const LABELS: Record<string, string> = {
  to: 'To',
  subject: 'Subject',
  body: 'Message',
  jobUrl: 'Job link',
  title: 'Job title',
  company: 'Company',
  answers: 'Answers',
  keywords: 'Search for',
  location: 'Location',
  easyApplyOnly: 'Easy apply only',
  query: 'Search for',
  maxResults: 'How many',
};

const ORDER = [
  'to',
  'subject',
  'body',
  'jobUrl',
  'title',
  'company',
  'keywords',
  'location',
  'query',
  'maxResults',
  'easyApplyOnly',
  'answers',
];

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${text(v)}`)
      .join('\n');
  }
  return JSON.stringify(value);
}

/**
 * Everything the owner is about to allow, as plain text lines: for an email the
 * recipient, subject and full text; for an application the link, title,
 * company and answers.
 */
export function payloadLines(task: AgentTask): PayloadLine[] {
  if (task.about) {
    return task.about.input
      .map((line) => ({ label: line.label, value: text(line.value) }))
      .filter((line) => line.value !== '');
  }
  const keys = Object.keys(task.payload);
  const sorted = [
    ...ORDER.filter((k) => keys.includes(k)),
    ...keys.filter((k) => !ORDER.includes(k)),
  ];
  return sorted
    .map((key) => ({ label: LABELS[key] ?? key, value: text(task.payload[key]) }))
    .filter((line) => line.value !== '');
}

/** The note after an OK; the runner is not started by it. */
export function allowedNote(runnerRunning: boolean): string {
  return runnerRunning ? 'Allowed.' : 'Allowed. It goes out when you start the agent.';
}
