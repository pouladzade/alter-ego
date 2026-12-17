import type { AgentTaskKind } from '@alter-ego/shared';

/*
 * The one place that connects expert tasks to the four task kinds the agent
 * runs today (docs/28 section 11). It is the only code that may name an
 * expert. A task without an entry here cannot be started: no capability runs it.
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

/** Whether a capability runs this task today. */
export function isRunnable(expert: string, task: string): boolean {
  return find(expert, task) !== undefined;
}

/** The kinds the agent runs for one expert; its tasks, activity and ledger rows. */
export function kindsOf(expert: string): AgentTaskKind[] {
  return MAPPINGS.filter((m) => m.expert === expert).map((m) => m.kind);
}

/** Which expert task an existing task of this kind is. */
export function taskOfKind(kind: AgentTaskKind): { expert: string; task: string } {
  const mapping = MAPPINGS.find((m) => m.kind === kind);
  if (!mapping) {
    throw new Error(`no expert task for ${kind}`);
  }
  return { expert: mapping.expert, task: mapping.task };
}

/** The form of an expert task as a candidate for today's create route; null if nothing runs it. */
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
  return MAPPINGS.find((m) => m.kind === kind)?.toInput(payload) ?? {};
}

/** The form field behind a payload field, for error messages. */
export function inputFieldOf(kind: AgentTaskKind, payloadField: string): string {
  return MAPPINGS.find((m) => m.kind === kind)?.fields[payloadField] ?? payloadField;
}
