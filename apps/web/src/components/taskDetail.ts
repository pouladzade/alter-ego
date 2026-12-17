import type {
  AgentEvent,
  AgentTask,
  AgentTaskKind,
  CreateAgentTaskInput,
  ExpertTaskInput,
} from '@alter-ego/shared';
import {
  expertTaskPayloadSchema,
  gmailReadPayloadSchema,
  gmailSendPayloadSchema,
  linkedinApplyPayloadSchema,
  linkedinSearchPayloadSchema,
} from '@alter-ego/shared';

import type { IconName } from './Icon';

/**
 * Pure presentation helpers for the task detail panel and the board strips.
 * Task payloads and results are untrusted JSON produced by the browser agent,
 * so every helper degrades to an empty value instead of throwing.
 */

const KIND_NAME: Record<AgentTaskKind, string> = {
  linkedin_apply: 'LinkedIn application',
  linkedin_search: 'LinkedIn search',
  gmail_send: 'Send email',
  gmail_read: 'Read email',
  // Only shown when the expert of the task is no longer there.
  expert_task: 'Task of a removed expert',
};

const KIND_ICON: Record<AgentTaskKind, IconName> = {
  linkedin_apply: 'apply',
  linkedin_search: 'search',
  gmail_send: 'mail-send',
  gmail_read: 'mail-read',
  expert_task: 'tool',
};

/** What kind of work this is, in the words of its expert. */
export function taskKindName(task: AgentTask): string {
  return task.about ? `${task.about.expertName}: ${task.about.title}` : KIND_NAME[task.kind];
}

export function taskIcon(task: AgentTask): IconName {
  return task.about?.icon ?? KIND_ICON[task.kind];
}

/** Renders an unknown payload value as text; empty string when unusable. */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

/** Human duration like `2m 41s`; empty string for missing or malformed dates. */
export function formatDuration(startIso: string | null, endIso: string | null): string {
  if (!startIso || !endIso) return '';
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (Number.isNaN(start) || Number.isNaN(end)) return '';
  const total = Math.max(0, Math.floor((end - start) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/**
 * The useful identity of a task, shown as the strip headline: apply = job
 * title and company (falling back to the job link host), send = recipient and
 * subject, search = keywords and location, read = the query.
 */
export function taskTitle(task: AgentTask): string {
  const p = task.payload;
  switch (task.kind) {
    case 'linkedin_apply': {
      const title = textOf(p['title']);
      const company = textOf(p['company']);
      const both = [title, company].filter((v) => v !== '').join(' · ');
      if (both !== '') return both;
      const jobUrl = textOf(p['jobUrl']);
      if (jobUrl === '') return '';
      try {
        return new URL(jobUrl).hostname;
      } catch {
        return jobUrl;
      }
    }
    case 'gmail_send': {
      const to = textOf(p['to']);
      const subject = textOf(p['subject']);
      return [to, subject].filter((v) => v !== '').join(' — ');
    }
    case 'linkedin_search': {
      const keywords = textOf(p['keywords']);
      const location = textOf(p['location']);
      return location !== '' ? `${keywords} — ${location}` : keywords;
    }
    case 'gmail_read':
      return textOf(p['query']);
    case 'expert_task': {
      const words = task.about?.input.find((line) => typeof line.value === 'string');
      return textOf(words?.value) || (task.about?.title ?? '');
    }
  }
}

/** First non-empty line of an error message. */
export function firstErrorLine(error: string | null): string {
  if (!error) return '';
  const line = error.split('\n').find((l) => l.trim() !== '');
  return line?.trim() ?? '';
}

/**
 * Strip meta line: the status, the duration for finished tasks, and the first
 * line of the error for failed ones. Missing timestamps degrade to status only.
 */
export function taskSubtitle(task: AgentTask): string {
  switch (task.status) {
    case 'queued':
      return 'queued';
    case 'running':
      return 'running';
    case 'succeeded':
      return withDuration(task, 'succeeded');
    case 'cancelled':
      return withDuration(task, 'cancelled');
    case 'failed': {
      const base = withDuration(task, 'failed');
      const first = firstErrorLine(task.error);
      return first !== '' ? `${base} · ${first}` : base;
    }
  }
}

/**
 * The `result.assumed` list as `{question, answer}` pairs. Non-object items
 * are skipped and empty pairs dropped; anything else yields an empty list.
 */
export function assumedAnswers(result: Record<string, unknown> | null): Array<{
  question: string;
  answer: string;
}> {
  const value = result === null ? undefined : result['assumed'];
  if (!Array.isArray(value)) return [];
  const pairs: Array<{ question: string; answer: string }> = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const question = textOf(record['question']);
    const answer = textOf(record['answer']);
    if (question !== '' || answer !== '') {
      pairs.push({ question, answer });
    }
  }
  return pairs;
}

/** A top-level result key whose value is an array of objects (a card list). */
export interface ResultCardGroup {
  key: string;
  items: Array<Record<string, unknown>>;
}

/**
 * Every array-of-objects value in the result (for example `jobs_with_links`,
 * `jobs_without_links`, `mails`), as card groups. Empty arrays, non-object
 * items and scalar values are ignored; `summary` and `assumed` are excluded
 * because they render in their own sections.
 */
export function resultCards(result: Record<string, unknown> | null): ResultCardGroup[] {
  if (result === null) return [];
  const groups: ResultCardGroup[] = [];
  for (const [key, value] of Object.entries(result)) {
    if (key === 'summary' || key === 'assumed') continue;
    if (!Array.isArray(value) || value.length === 0) continue;
    const items = value.filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === 'object' && !Array.isArray(item),
    );
    if (items.length === 0) continue;
    groups.push({ key, items });
  }
  return groups;
}

/**
 * Remaining result keys (not `summary`, not `assumed`, not card lists) as
 * label/value rows. Empty values are dropped.
 */
export function resultRows(result: Record<string, unknown> | null): Array<{
  key: string;
  value: string;
}> {
  if (result === null) return [];
  const cardKeys = new Set(resultCards(result).map((g) => g.key));
  const rows: Array<{ key: string; value: string }> = [];
  for (const [key, value] of Object.entries(result)) {
    if (key === 'summary' || key === 'assumed' || cardKeys.has(key)) continue;
    const text = textOf(value);
    if (text !== '') rows.push({ key, value: text });
  }
  return rows;
}

/**
 * Sum of the numeric `data.costUsd` values across the task's events.
 * Non-numeric or missing values contribute nothing.
 */
export function eventCost(events: readonly AgentEvent[]): number {
  let total = 0;
  for (const event of events) {
    const data = event.data;
    if (data === null || typeof data !== 'object') continue;
    const cost = data['costUsd'];
    if (typeof cost === 'number' && Number.isFinite(cost)) {
      total += cost;
    }
  }
  return total;
}

/**
 * Rebuilds the create-task input for "Run again" from the stored payload.
 * The payload is re-validated with the shared zod schemas (stored payloads
 * are untrusted); a malformed payload yields null so the action can be
 * disabled instead of submitting invalid data.
 */
export function taskRerunInput(task: AgentTask): CreateAgentTaskInput | ExpertTaskInput | null {
  switch (task.kind) {
    case 'expert_task': {
      const parsed = expertTaskPayloadSchema.safeParse(task.payload);
      return parsed.success && task.about ? { kind: 'expert_task', payload: parsed.data } : null;
    }
    case 'linkedin_search': {
      const parsed = linkedinSearchPayloadSchema.safeParse(task.payload);
      return parsed.success ? { kind: 'linkedin_search', payload: parsed.data } : null;
    }
    case 'linkedin_apply': {
      const parsed = linkedinApplyPayloadSchema.safeParse(task.payload);
      return parsed.success ? { kind: 'linkedin_apply', payload: parsed.data } : null;
    }
    case 'gmail_read': {
      const parsed = gmailReadPayloadSchema.safeParse(task.payload);
      return parsed.success ? { kind: 'gmail_read', payload: parsed.data } : null;
    }
    case 'gmail_send': {
      const parsed = gmailSendPayloadSchema.safeParse(task.payload);
      return parsed.success ? { kind: 'gmail_send', payload: parsed.data } : null;
    }
  }
}

function withDuration(task: AgentTask, outcome: string): string {
  const duration = formatDuration(task.startedAt, task.finishedAt);
  return duration !== '' ? `${outcome} · ${duration}` : outcome;
}

/** The `result.summary` as display text, or an empty string. */
export function resultSummary(result: Record<string, unknown> | null): string {
  if (result === null) return '';
  return textOf(result['summary']);
}
