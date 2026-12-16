import type { AgentTask } from '@alter-ego/shared';
import { resultCards } from './taskDetail';

/**
 * Pure Mail & Jobs view data: turns finished `gmail_read` and `linkedin_search`
 * tasks into flat display records. Task results are untrusted JSON produced by
 * the browser agent, so every field degrades to an empty string instead of
 * throwing.
 */

export interface MailRecord {
  id: string;
  taskId: string;
  subject: string;
  contact: string;
  date: string;
  preview: string;
  link: string;
}

export interface JobRecord {
  id: string;
  taskId: string;
  role: string;
  company: string;
  location: string;
  outcome: string;
  link: string;
}

export interface MailJobsRecords {
  mails: MailRecord[];
  jobs: JobRecord[];
}

/** Renders an unknown payload value as text; empty string when unusable. */
function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

/** First non-empty value across the given keys. */
function first(item: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = text(item[key]);
    if (value !== '') return value;
  }
  return '';
}

/** The human outcome of a job record: explicit text, or Easy Apply state. */
function jobOutcome(item: Record<string, unknown>): string {
  const explicit = text(item['outcome']);
  if (explicit !== '') return explicit;
  const easy = item['easy'] ?? item['easyApply'] ?? item['easy_apply'];
  if (easy === true) return 'Easy Apply';
  if (easy === false) return 'Not Easy Apply';
  return '';
}

/**
 * Turns the finished read/search tasks into mail and job display records.
 * Non-succeeded tasks and other kinds are ignored; card groups with no usable
 * fields still yield a record so the view can show what little it has.
 */
export function tasksToRecords(tasks: readonly AgentTask[]): MailJobsRecords {
  const mails: MailRecord[] = [];
  const jobs: JobRecord[] = [];

  for (const task of tasks) {
    if (task.status !== 'succeeded') continue;
    if (task.kind === 'gmail_read') {
      for (const group of resultCards(task.result)) {
        group.items.forEach((item, index) => {
          mails.push({
            id: `${task.id}:${index}`,
            taskId: task.id,
            subject: first(item, ['subject']),
            contact: first(item, ['from', 'contact', 'sender']),
            date: first(item, ['date']),
            preview: first(item, ['preview', 'summary', 'note', 'body']),
            link: first(item, ['link', 'url']),
          });
        });
      }
    } else if (task.kind === 'linkedin_search') {
      for (const group of resultCards(task.result)) {
        group.items.forEach((item, index) => {
          jobs.push({
            id: `${task.id}:${index}`,
            taskId: task.id,
            role: first(item, ['title', 'role']),
            company: first(item, ['company']),
            location: first(item, ['location']),
            outcome: jobOutcome(item),
            link: first(item, ['link', 'url']),
          });
        });
      }
    }
  }

  return { mails, jobs };
}
