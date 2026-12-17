import { createHash } from 'node:crypto';
import type {
  AgentTask,
  ExpertEffect,
  ExpertManifest,
  ExpertTask,
  TaskAbout,
} from '@alter-ego/shared';
import { OUTGOING_EFFECTS, expertTaskPayloadSchema } from '@alter-ego/shared';
import { linkedinJobId } from '@alter-ego/storage';
import type { EffectTarget } from '@alter-ego/storage';
import type { LoadedExpert } from './expert-loader';

/*
 * What the core reads from an expert's files to carry out one of its tasks:
 * where it may go, what it may type, which buttons are final, how often, and
 * what makes an action "the same one again". The gate and the ledger work from
 * this plan; no expert is named here.
 */

/** Effects the browser can carry out today. Paying needs the amount to be read first. */
const RUNNABLE: readonly ExpertEffect[] = [
  'observe',
  'draft',
  'communicate',
  'submit',
  'publish',
  'disclose',
];

export interface FinalRule {
  link: boolean;
  matches: (label: string) => boolean;
  done: ((label: string) => boolean) | null;
}

export interface TaskPlan {
  sites: readonly string[];
  /** Effects that leave the laptop. Empty: the task only reads. */
  outgoing: readonly ExpertEffect[];
  finals: readonly FinalRule[];
  writes: 'nothing' | 'input' | 'own_words';
  /** Values that must be on the page, exactly, before a final button. */
  exact: readonly { name: string; value: string }[];
  /** Every value of the form, as text. */
  values: readonly string[];
  /** Most final actions of this task, and the part of an address that names one item. */
  max: number;
  link: string | null;
  repeats: boolean;
  /** The address where a task begins that may go wherever its pages lead; null: only `sites`. */
  start: string | null;
  /** What one action is about; null when the template needs an item that is not known. */
  target: (seen: SeenAction | null) => EffectTarget | null;
}

/** What the gate saw right before a final button. */
export interface SeenAction {
  item: string;
  /** Text typed since the last action. */
  content: string;
  site: string;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** "Invite * to connect" as a test for the words on a button. */
export function wordsTest(pattern: string): (label: string) => boolean {
  const parts = pattern
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const test = new RegExp(`^${parts.join('.*')}$`);
  return (label) => test.test(label);
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

function allText(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(allText);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(allText);
  const one = asText(value);
  return one === '' ? [] : [one];
}

/**
 * A link as the name of one thing. A LinkedIn job is the same one in every form of its address and
 * for every task, so nobody applies twice; elsewhere the parts that only track visitors do not count.
 */
function sameLink(value: string): { text: string; job: boolean } {
  try {
    const url = new URL(value);
    const job = /(^|\.)linkedin\.com$/.test(url.hostname) ? linkedinJobId(value) : null;
    if (job !== null) return { text: `linkedin:job:${job}`, job: true };
    url.hash = '';
    for (const name of [...url.searchParams.keys()]) {
      if (/^(utm_.*|gclid|fbclid|trk|trackingid|refid)$/i.test(name)) url.searchParams.delete(name);
    }
    return { text: url.href.replace(/\/$/, '').toLowerCase(), job: false };
  } catch {
    return { text: value, job: false };
  }
}

/** Whether the app can carry out this task of a file-defined expert today. */
export function canCarryOut(manifest: ExpertManifest, task: ExpertTask): boolean {
  return (
    manifest.capabilities.includes('browser') &&
    manifest.sites.length > 0 &&
    task.effects.every((e) => RUNNABLE.includes(e))
  );
}

export function planOf(
  expert: LoadedExpert,
  task: ExpertTask,
  input: Record<string, unknown>,
  now: Date,
): TaskPlan {
  const { manifest } = expert;
  const value = (reference: string): string => asText(input[reference.slice('input.'.length)]);
  const asked = task.each ? Number(value(task.each.max)) : 1;
  const template = task.target ?? '';
  const prefix = `${manifest.id}:${task.id}:`;
  const written = JSON.stringify(task.exact.map((name) => value(name).trim()));
  return {
    sites: manifest.sites,
    outgoing: task.effects.filter((e) => OUTGOING_EFFECTS.includes(e)),
    finals: manifest.final_actions
      .filter((f) => task.effects.includes(f.effect))
      .map((f) => ({
        link: f.role === 'link',
        matches: wordsTest(f.name),
        done: f.done === undefined ? null : wordsTest(f.done),
      })),
    writes: task.writes ?? (task.exact.length > 0 ? 'input' : 'nothing'),
    exact: task.exact.map((name) => ({
      name: name.slice('input.'.length),
      value: value(name),
    })),
    values: allText(input),
    max: Number.isInteger(asked) && asked > 0 ? asked : 1,
    link: task.each?.link ?? null,
    repeats: task.each !== undefined,
    start: task.follow === undefined ? null : value(task.follow),
    target: (seen) => {
      // A task that writes its own words is only known by them at the moment of sending.
      const ownWords = task.writes === 'own_words';
      const needsPage = template.includes('{item}') || (ownWords && template.includes('{content}'));
      if (template === '' || (needsPage && seen === null)) {
        return null;
      }
      const contentHash = sha256(ownWords ? (seen?.content ?? '') : written);
      const site = seen?.site ?? manifest.sites[0] ?? '';
      if (task.follow !== undefined && template === `{${task.follow}}`) {
        const { text, job } = sameLink(value(task.follow));
        return { key: job ? text : `${prefix}${text}`, site, contentHash };
      }
      const key = template.replace(/\{([^}]*)\}/g, (_, name: string) => {
        if (name === 'item') return seen?.item ?? '';
        if (name === 'content') return contentHash;
        if (name === 'today') return now.toISOString().slice(0, 10);
        return value(name).trim().toLowerCase();
      });
      return { key: `${prefix}${key}`, site, contentHash };
    },
  };
}

/** Name, title and form of an expert's task, for lists and questions to the owner. */
export function aboutOf(expert: LoadedExpert, task: AgentTask): TaskAbout | null {
  const payload = expertTaskPayloadSchema.safeParse(task.payload);
  if (!payload.success) {
    return null;
  }
  const { manifest, schemas } = expert;
  const found = manifest.tasks.find((t) => t.id === payload.data.task);
  const fields = schemas[payload.data.task]?.input.properties ?? {};
  return {
    expert: manifest.id,
    expertName: manifest.name,
    icon: manifest.icon,
    title: found?.title ?? manifest.name,
    input: Object.entries(fields).flatMap(([name, field]) => {
      const value = payload.data.input[name];
      return value === undefined || value === '' ? [] : [{ label: field.title ?? name, value }];
    }),
  };
}
