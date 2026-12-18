import { z } from 'zod';
import type { AgentTask } from './agent';

/* -------------------------------------------------------------------------- */
/* Expert contract                                                            */
/*                                                                            */
/* What an expert file may contain, and what the server tells the dashboard   */
/* about it. Specification: docs/28-expert-specification.md. Every object is   */
/* strict: an unknown field stops the install.                                */
/* -------------------------------------------------------------------------- */

export const expertEffectSchema = z.enum([
  'observe',
  'draft',
  'local_write',
  'local_exec',
  'local_privileged',
  'communicate',
  'submit',
  'publish',
  'pay',
  'disclose',
  'delete',
  'commit',
]);
export type ExpertEffect = z.infer<typeof expertEffectSchema>;

/** Effects that leave the laptop. */
export const OUTGOING_EFFECTS: readonly ExpertEffect[] = [
  'communicate',
  'submit',
  'publish',
  'pay',
  'disclose',
];

export const expertCapabilitySchema = z.enum([
  'browser',
  'documents.read',
  'files',
  'shell',
  'message',
]);
export type ExpertCapability = z.infer<typeof expertCapabilitySchema>;

/* --------------------------------- fields --------------------------------- */

export const fieldViewSchema = z.enum(['long_text', 'money', 'table', 'cards', 'document']);

/** The part of JSON Schema an expert may use for forms, results and settings. */
export interface ExpertField {
  type: 'object' | 'string' | 'integer' | 'number' | 'boolean' | 'array';
  title?: string | undefined;
  description?: string | undefined;
  default?: string | number | boolean | undefined;
  enum?: string[] | undefined;
  format?: 'date' | 'email' | 'uri' | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
  minimum?: number | undefined;
  maximum?: number | undefined;
  minItems?: number | undefined;
  maxItems?: number | undefined;
  view?: z.infer<typeof fieldViewSchema> | undefined;
  /** ISO 4217; money is an integer in minor units. */
  currency?: string | undefined;
  required?: string[] | undefined;
  properties?: Record<string, ExpertField> | undefined;
  items?: ExpertField | undefined;
}

const fieldName = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);

export const expertFieldSchema: z.ZodType<ExpertField> = z.lazy(() =>
  z.strictObject({
    type: z.enum(['object', 'string', 'integer', 'number', 'boolean', 'array']),
    title: z.string().max(120).optional(),
    description: z.string().max(400).optional(),
    default: z.union([z.string(), z.number(), z.boolean()]).optional(),
    enum: z.array(z.string().max(120)).min(1).max(50).optional(),
    format: z.enum(['date', 'email', 'uri']).optional(),
    minLength: z.number().int().min(0).optional(),
    maxLength: z.number().int().min(1).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    minItems: z.number().int().min(0).optional(),
    maxItems: z.number().int().min(1).optional(),
    view: fieldViewSchema.optional(),
    currency: currency.optional(),
    required: z.array(fieldName).optional(),
    properties: z.record(fieldName, expertFieldSchema).optional(),
    items: expertFieldSchema.optional(),
  }),
);

/* --------------------------------- limits --------------------------------- */

export const limitModeSchema = z.enum(['alone', 'ask', 'blocked']);
export type LimitMode = z.infer<typeof limitModeSchema>;

const count = z.number().int().min(0).max(10_000);
const minor = z.number().int().min(0).max(100_000_000);

const limitFields = {
  mode: limitModeSchema,
  perDay: count.optional(),
  perMonth: count.optional(),
  minSecondsBetween: z.number().int().min(0).max(86_400).optional(),
  breakAfter: z
    .strictObject({ count: count.min(1), minutes: z.number().int().min(0).max(1440) })
    .optional(),
  money: z
    .strictObject({
      currency,
      perAction: minor.optional(),
      perDay: minor.optional(),
      perMonth: minor.optional(),
    })
    .optional(),
  sites: z.array(z.string().max(253)).max(50).optional(),
  recipients: z.array(z.string().max(320)).max(200).optional(),
};

/** The values of one rule, as the owner edits them. */
export const limitValuesSchema = z.strictObject(limitFields);
export type LimitValues = z.infer<typeof limitValuesSchema>;

export const limitTargetSchema = z.union([expertEffectSchema, z.literal('outgoing')]);
export type LimitTarget = z.infer<typeof limitTargetSchema>;

export const limitRuleSchema = z.strictObject({
  /** An expert id, or `*` for all. */
  expert: z.string(),
  effect: limitTargetSchema,
  ...limitFields,
});
export type LimitRule = z.infer<typeof limitRuleSchema>;

/* --------------------------------- reports -------------------------------- */

const source = z.enum(['ledger', 'results']);
const label = z.string().min(1).max(120);

export const reportBlockSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('number'),
    label,
    source,
    task: z.string().optional(),
    sum: z.string().optional(),
    average: z.string().optional(),
    smallest: z.string().optional(),
    largest: z.string().optional(),
  }),
  z.strictObject({ type: z.literal('limit'), effect: expertEffectSchema }),
  z.strictObject({
    type: z.literal('chart'),
    kind: z.enum(['bar', 'line']),
    title: label.optional(),
    source,
    task: z.string().optional(),
    sum: z.string().optional(),
    /** `day`, `week`, `month`, or the name of a choice field in the result. */
    by: z.string(),
  }),
  z.strictObject({
    type: z.literal('table'),
    title: label.optional(),
    source,
    task: z.string().optional(),
    columns: z.array(fieldName).min(1).max(12),
  }),
  z.strictObject({
    type: z.literal('cards'),
    title: label.optional(),
    source: z.literal('results'),
    task: z.string(),
    heading: fieldName,
    details: z.array(fieldName).max(8).default([]),
    link: fieldName.optional(),
  }),
  z.strictObject({ type: z.literal('text'), text: z.string().min(1).max(1000) }),
]);
export type ReportBlock = z.infer<typeof reportBlockSchema>;

export const expertReportSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,59}$/),
  title: label,
  period: z.literal('month'),
  blocks: z.array(reportBlockSchema).min(1).max(30),
});
export type ExpertReport = z.infer<typeof expertReportSchema>;

/* -------------------------------- manifest -------------------------------- */

const contentFile = z
  .string()
  .regex(/^[a-z0-9_-]+(\/[a-z0-9_.-]+)*\.json$|^[a-z0-9_.-]+\.json$/)
  .refine((path) => !path.includes('..'), 'must stay inside the expert');
const host = z.string().regex(/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/);

export const expertTaskSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,59}$/),
  title: label,
  input: contentFile,
  result: contentFile,
  effects: z.array(expertEffectSchema).min(1),
  target: z.string().max(300).optional(),
  exact: z.array(z.string().regex(/^input\.[a-z][a-z0-9_]*$/)).default([]),
  /**
   * The task repeats its final action, each time on another item of the page. `max` is the whole
   * number in the form that bounds it. `link` is the part of an address that names an item, such
   * as `/in/`; without it the nearest link counts.
   */
  each: z
    .strictObject({
      max: z.string().regex(/^input\.[a-z][a-z0-9_]*$/),
      link: z
        .string()
        .regex(/^\/[a-z0-9/_-]*\/$/i)
        .max(60)
        .optional(),
    })
    .optional(),
  /**
   * What the task may type outside search fields: nothing, only values of its form, or its own
   * words. Default: values of the form when `exact` is used, otherwise nothing.
   */
  writes: z.enum(['nothing', 'input', 'own_words']).optional(),
  /**
   * The link in the form where the task starts. It may go wherever that page leads, such as from a
   * job to the form of the company. Its final action then happens there, not on the expert's sites.
   */
  follow: z
    .string()
    .regex(/^input\.[a-z][a-z0-9_]*$/)
    .optional(),
  /** Settings with `view: "document"`: the files this task may give to the website it works on. */
  uploads: z
    .array(z.string().regex(/^settings\.[a-z][a-z0-9_]*$/))
    .max(5)
    .default([]),
  /**
   * A task whose only effect is `observe` may name the list in its result that holds the items it
   * found. The core remembers what it has seen and shows only what is new. `address` is the field
   * of one item that holds its full address on the site, `link` a part of that address that marks
   * one item, `title` the headline and `line` the line below it. `changes` names a value that
   * changes when the item has new content (for mail: the time of the latest message); the key
   * then includes it, so a new reply in a thread already seen counts as news.
   */
  news: z
    .strictObject({
      items: fieldName,
      address: fieldName,
      link: z
        .string()
        .regex(/^[#/][a-z0-9/_#-]*\/$/i)
        .max(60),
      title: fieldName,
      line: fieldName.optional(),
      changes: fieldName.optional(),
    })
    .optional(),
  confirm: z.string().min(1).max(400),
  /** Where the task may be started from. Leave out `schedule` when repeating it makes no sense. */
  can_start: z.array(z.enum(['owner', 'chat', 'schedule'])).default(['owner', 'chat', 'schedule']),
});
export type ExpertTask = z.infer<typeof expertTaskSchema>;

export const finalActionSchema = z.strictObject({
  role: z.enum(['button', 'link', 'menuitem']),
  /** The words on it. `*` stands for anything, as in "Invite * to connect". */
  name: label,
  /** The words the same item shows once it is done, such as "Pending*". */
  done: label.optional(),
  effect: expertEffectSchema,
  amount_near: label.optional(),
});

/** Symbols an expert may choose for its place in the dashboard. */
export const expertIconSchema = z.enum([
  'tool',
  'job',
  'mail-read',
  'search',
  'document',
  'chat',
  'case',
  'cost',
  'clock',
  'history',
]);
export type ExpertIcon = z.infer<typeof expertIconSchema>;

export const expertManifestSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,59}$/),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  name: z.string().min(1).max(60),
  summary: z.string().min(1).max(200),
  icon: expertIconSchema.default('tool'),
  capabilities: z.array(expertCapabilitySchema).min(1),
  sites: z.array(host).default([]),
  needs: z
    .strictObject({
      facts: z.array(fieldName).default([]),
      documents: z.array(z.string().max(60)).default([]),
      vault: z.array(z.string().max(60)).default([]),
      sets: z.array(z.string().max(60)).default([]),
    })
    .default({ facts: [], documents: [], vault: [], sets: [] }),
  tasks: z.array(expertTaskSchema).min(1).max(30),
  final_actions: z.array(finalActionSchema).default([]),
  suggested_limits: z
    .array(z.strictObject({ effect: limitTargetSchema, ...limitFields }))
    .default([]),
  settings: contentFile.optional(),
  reports: z.array(contentFile).max(20).default([]),
});
export type ExpertManifest = z.infer<typeof expertManifestSchema>;

/* ------------------------------ roles and rules ---------------------------- */

/** What a role made by the owner may do besides looking. Paying and deleting need a real expert. */
export const roleEffectSchema = z.enum(['communicate', 'submit', 'publish']);
export type RoleEffect = z.infer<typeof roleEffectSchema>;

/** A new role, in the owner's words. The app builds the expert from it. */
export const roleDefinitionSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  icon: expertIconSchema.default('tool'),
  /** What it is responsible for and how it should work. */
  duty: z.string().trim().min(1).max(6000),
  sites: z.array(host).min(1).max(10),
  may: z.array(roleEffectSchema).max(3).default([]),
  mode: z.enum(['alone', 'ask']).default('alone'),
  perDay: z.number().int().min(1).max(500).default(10),
});
export type RoleDefinition = z.infer<typeof roleDefinitionSchema>;

/** PUT /api/experts/:id/rules and PUT /api/rules: the whole list, in order. */
export const rulesInputSchema = z.strictObject({
  rules: z.array(z.string().trim().min(1).max(500)).max(50),
});

/** GET /api/rules */
export interface GeneralRules {
  rules: string[];
}

/* ------------------------------ the expert file ---------------------------- */

/** Most bytes of an `.expert` file, all its files together. */
export const EXPERT_FILE_MAX_BYTES = 1_000_000;
/** Ids that are pages or routes of the app, so no expert can have them. */
export const RESERVED_EXPERT_IDS: readonly string[] = ['new', 'install', 'files'];

const expertTextFileSchema = z.strictObject({
  path: z.string().min(1).max(300),
  text: z.string().max(EXPERT_FILE_MAX_BYTES),
});
export type ExpertTextFile = z.infer<typeof expertTextFileSchema>;

/** An expert as it comes from the owner: one packed file in base64, or its files as text. */
export const expertSourceSchema = z.union([
  z.strictObject({ archive: z.string().min(1).max(3_000_000) }),
  z.strictObject({ files: z.array(expertTextFileSchema).min(1).max(200) }),
]);
export type ExpertSourceInput = z.infer<typeof expertSourceSchema>;

/** POST /api/experts/files/check; `id` when an installed expert is being changed. */
export const checkExpertInputSchema = z.strictObject({
  source: expertSourceSchema,
  id: z.string().max(60).optional(),
});

/** POST /api/experts/files and PUT /api/experts/:id/files */
export const saveExpertInputSchema = z.strictObject({
  source: expertSourceSchema,
  /** The owner saw what it newly asks for. Without this such a version is refused. */
  accept: z.boolean().default(false),
});

export const copyExpertInputSchema = z.strictObject({ name: z.string().trim().min(1).max(60) });

/** Where an expert comes from. Only `own` files can be changed in the app. */
export type ExpertOrigin = 'builtin' | 'folder' | 'role' | 'own';

/** GET /api/experts/:id/files */
export interface ExpertFiles {
  id: string;
  origin: ExpertOrigin;
  files: ExpertTextFile[];
  /** Whether a state from before the last change is kept. */
  canGoBack: boolean;
}

/** What an expert file says and asks for, before anything is installed. */
export interface ExpertCheck {
  /** What is wrong, one line each. Empty: it can be installed. */
  problems: string[];
  files: ExpertTextFile[];
  about: {
    id: string;
    version: string;
    name: string;
    summary: string;
    icon: ExpertIcon;
    /** One line each, to be read after "It may". */
    asks: string[];
    /** Tasks the app cannot carry out today. */
    notYet: string[];
  } | null;
  /** The installed version it would replace. */
  replaces: string | null;
  /** What it asks for that the installed version does not. */
  newAsks: string[];
}

/* ------------------------ what the dashboard receives ---------------------- */

/** GET /api/experts */
export interface ExpertSummary {
  id: string;
  version: string;
  name: string;
  summary: string;
  icon: ExpertIcon;
  on: boolean;
  running: number;
  /** Tasks that a rule holds until the owner says OK. */
  waiting: number;
  /** Outgoing actions with an unclear result that the owner must check. */
  unclear: number;
  lastActivityAt: string | null;
}

/** GET /api/experts/:id/tasks: a task of the agent, with the expert task it belongs to. */
export type ExpertTaskItem = AgentTask & { task: string };

export interface ExpertTaskView {
  id: string;
  title: string;
  effects: ExpertEffect[];
  confirm: string;
  input: ExpertField;
  result: ExpertField;
  /** Whether it can be done again and again at set times. */
  repeats: boolean;
}

export type LimitControl =
  'perDay' | 'perMonth' | 'minSecondsBetween' | 'breakAfter' | 'money' | 'sites' | 'recipients';

/** One row on the limits page. `rule` is what holds now. */
export interface LimitView {
  effect: LimitTarget;
  label: string;
  rule: LimitValues;
  /** Who set it: the owner for this expert, the owner for all, or the starting value. */
  from: 'expert' | 'all' | 'start';
  /** A stricter suggestion of the expert that applies until the owner sets a rule. */
  suggestion: LimitValues | null;
  controls: LimitControl[];
  used: { today: number; month: number; money: { today: number; month: number } | null };
  /** The rule as one plain sentence, written by the core. */
  sentence: string;
}

/** GET /api/experts/:id — everything needed to draw the page. */
export interface ExpertPage {
  expert: ExpertSummary;
  tasks: ExpertTaskView[];
  /** Totals over several effects first, then one row per effect of this expert. */
  limits: LimitView[];
  settings: { schema: ExpertField; values: Record<string, unknown> } | null;
  reports: { id: string; title: string }[];
  /** The owner's rules in words: followed, not guaranteed. */
  rules: { own: string[]; general: string[] };
  /** Set when the owner made this role in the app; then it can be changed and removed. */
  role: RoleDefinition | null;
  origin: ExpertOrigin;
  permissions: {
    capabilities: ExpertCapability[];
    sites: string[];
    /** Titles of the tasks that may go to any website their link leads to. */
    follows: string[];
    facts: string[];
    documents: string[];
    vault: string[];
  };
}

/** POST /api/experts/:id/tasks/:task/check — asked while the owner fills in the form. */
export interface TaskCheck {
  decision: 'alone' | 'ask' | 'wait' | 'refuse' | 'invalid';
  sentence: string;
  /** Messages by field name, for `invalid`. */
  errors: Record<string, string>;
}

export type ReportValue = string | number | boolean | null;

/** A report block with its figures. The core calculates every number. */
export type ReportBlockData =
  | {
      type: 'number';
      label: string;
      value: number;
      currency: string | null;
      origin: 'app' | 'expert';
    }
  | { type: 'limit'; limit: LimitView }
  | {
      type: 'chart';
      kind: 'bar' | 'line';
      title: string | null;
      currency: string | null;
      origin: 'app' | 'expert';
      points: { key: string; label: string; value: number }[];
    }
  | {
      type: 'table';
      title: string | null;
      origin: 'app' | 'expert';
      columns: { name: string; field: ExpertField }[];
      rows: Record<string, unknown>[];
    }
  | {
      type: 'cards';
      title: string | null;
      items: {
        heading: string;
        details: { label: string; value: string }[];
        link: string | null;
      }[];
    }
  | { type: 'text'; text: string };

/** GET /api/experts/:id/reports/:report?month=YYYY-MM */
export interface ReportData {
  id: string;
  title: string;
  month: string;
  /** Entries the report covers, and how many outgoing actions are unclear. */
  entries: number;
  unclear: number;
  blocks: ReportBlockData[];
}

/** POST /api/experts/:id/tasks/:task — also the body of `/check`. */
export const startExpertTaskInputSchema = z.strictObject({
  input: z.record(z.string(), z.unknown()),
});
/** PATCH /api/experts/:id */
export const switchExpertInputSchema = z.strictObject({ on: z.boolean() });
/** PUT /api/experts/:id/settings */
export const expertSettingsInputSchema = z.strictObject({
  values: z.record(z.string(), z.unknown()),
});
