import type { AgentTaskKind } from '@alter-ego/shared';
import { expertTaskPayloadSchema } from '@alter-ego/shared';

/*
 * The first two experts took over four task kinds that existed before there were
 * expert files. This is the one place that connects them, and the only code that
 * may name an expert. Every other task is an `expert_task`, which names its
 * expert and task itself.
 */

interface Mapping {
  kind: AgentTaskKind;
  expert: string;
  task: string;
  /** The form of the task, as the payload of the existing kind. */
  toPayload: (input: Record<string, unknown>) => Record<string, unknown>;
  /** The payload of an existing task, as the form of the expert task. */
  toInput: (payload: Record<string, unknown>) => Record<string, unknown>;
  /** Name in the payload -> name in the form, to report errors on the right field. */
  fields: Record<string, string>;
}

function pick(source: Record<string, unknown>, names: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of names) {
    if (source[name] !== undefined) {
      out[name] = source[name];
    }
  }
  return out;
}

/** `[{question, answer}]` in the form, `{question: answer}` in the payload. */
function answersToPayload(list: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(list)) {
    for (const entry of list) {
      const { question, answer } = (entry ?? {}) as { question?: unknown; answer?: unknown };
      if (typeof question === 'string' && question !== '' && typeof answer === 'string') {
        out[question] = answer;
      }
    }
  }
  return out;
}

function answersToInput(record: unknown): { question: string; answer: string }[] {
  const entries = typeof record === 'object' && record !== null ? Object.entries(record) : [];
  return entries.map(([question, answer]) => ({ question, answer: String(answer) }));
}

const MAPPINGS: Mapping[] = [
  {
    kind: 'linkedin_search',
    expert: 'jobs',
    task: 'search',
    toPayload: (i) => ({
      keywords: i['keywords'],
      location: i['location'],
      easyApplyOnly: i['easy_apply'],
    }),
    toInput: (p) => ({
      keywords: p['keywords'],
      location: p['location'],
      easy_apply: p['easyApplyOnly'],
    }),
    fields: { keywords: 'keywords', location: 'location', easyApplyOnly: 'easy_apply' },
  },
  {
    kind: 'linkedin_apply',
    expert: 'jobs',
    task: 'apply',
    toPayload: (i) => ({
      ...pick(i, ['title', 'company']),
      jobUrl: i['job_url'],
      answers: answersToPayload(i['answers']),
    }),
    toInput: (p) => ({
      job_url: p['jobUrl'],
      ...pick(p, ['title', 'company']),
      answers: answersToInput(p['answers']),
    }),
    fields: { jobUrl: 'job_url', title: 'title', company: 'company', answers: 'answers' },
  },
  {
    kind: 'gmail_read',
    expert: 'email',
    task: 'read',
    toPayload: (i) => ({ query: i['query'], maxResults: i['count'] }),
    toInput: (p) => ({ query: p['query'], count: p['maxResults'] }),
    fields: { query: 'query', maxResults: 'count' },
  },
  {
    kind: 'gmail_send',
    expert: 'email',
    task: 'send',
    toPayload: (i) => pick(i, ['to', 'subject', 'body']),
    toInput: (p) => pick(p, ['to', 'subject', 'body']),
    fields: { to: 'to', subject: 'subject', body: 'body' },
  },
];

function find(expert: string, task: string): Mapping | undefined {
  return MAPPINGS.find((m) => m.expert === expert && m.task === task);
}

/** Which tasks, results and ledger rows belong to an expert. */
export function scopeOf(expert: string): { expert: string; kinds: AgentTaskKind[] } {
  return { expert, kinds: MAPPINGS.filter((m) => m.expert === expert).map((m) => m.kind) };
}

/** Which expert task a queued or finished task is. */
export function taskOf(
  kind: AgentTaskKind,
  payload: Record<string, unknown>,
): { expert: string; task: string } {
  if (kind === 'expert_task') {
    const { expert, task } = expertTaskPayloadSchema.parse(payload);
    return { expert, task };
  }
  const mapping = MAPPINGS.find((m) => m.kind === kind);
  if (!mapping) {
    throw new Error(`no expert task for ${kind}`);
  }
  return { expert: mapping.expert, task: mapping.task };
}

/** The same for a ledger row, which carries the names but not the payload. */
export function taskOfRow(row: {
  kind: AgentTaskKind;
  expert: string | null;
  task: string | null;
}): { expert: string; task: string } {
  return row.kind === 'expert_task'
    ? { expert: row.expert ?? '', task: row.task ?? '' }
    : taskOf(row.kind, {});
}

/** The form of an expert task as a task of a fixed kind; null when it has none. */
export function toCandidate(
  expert: string,
  task: string,
  input: Record<string, unknown>,
): { kind: AgentTaskKind; payload: Record<string, unknown> } | null {
  const mapping = find(expert, task);
  return mapping ? { kind: mapping.kind, payload: mapping.toPayload(input) } : null;
}

/** The form of an existing task, in the terms of its expert task. */
export function inputOfTask(
  kind: AgentTaskKind,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  if (kind === 'expert_task') {
    return expertTaskPayloadSchema.parse(payload).input;
  }
  return MAPPINGS.find((m) => m.kind === kind)?.toInput(payload) ?? {};
}

/** The form field behind a payload field, for error messages. */
export function inputFieldOf(kind: AgentTaskKind, payloadField: string): string {
  return MAPPINGS.find((m) => m.kind === kind)?.fields[payloadField] ?? payloadField;
}
