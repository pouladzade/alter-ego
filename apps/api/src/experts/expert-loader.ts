import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { z } from 'zod';
import type { ExpertEffect, ExpertField, ExpertManifest, ExpertReport } from '@alter-ego/shared';
import {
  OUTGOING_EFFECTS,
  expertFieldSchema,
  expertManifestSchema,
  expertReportSchema,
} from '@alter-ego/shared';
import { controlsFor } from './limit-controls';

export const MAX_FILE_BYTES = 1_000_000;
export const MAX_TOTAL_BYTES = 10_000_000;

/** Columns a report may show from a ledger row. */
export const LEDGER_COLUMNS = ['at', 'task', 'target', 'state', 'amount', 'currency'] as const;
const CALENDAR = ['day', 'week', 'month'];

const containerSchema = z.strictObject({
  format: z.literal('alter-ego/expert'),
  format_version: z.literal(1),
  expert: expertManifestSchema,
});

export interface LoadedExpert {
  manifest: ExpertManifest;
  /** Hash of every file; a changed file is a new version. */
  contentHash: string;
  instructions: string;
  /** Input and result schema of each task, by task id. */
  schemas: Record<string, { input: ExpertField; result: ExpertField }>;
  settings: ExpertField | null;
  reports: ExpertReport[];
}

export type LoadResult =
  | { ok: true; expert: LoadedExpert; files: Map<string, Buffer> }
  | { ok: false; problems: string[] };

interface Collected {
  files: Map<string, Buffer>;
  problems: string[];
}

/** Reads the folder without following links, within the size limits. */
function collect(root: string): Collected {
  const files = new Map<string, Buffer>();
  const problems: string[] = [];
  let total = 0;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const name = relative(root, full).split(sep).join('/');
      if (entry.isSymbolicLink()) {
        problems.push(`${name}: a link is not allowed`);
      } else if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const size = lstatSync(full).size;
        if (size > MAX_FILE_BYTES) {
          problems.push(`${name}: larger than ${MAX_FILE_BYTES / 1_000_000} MB`);
        } else {
          total += size;
          if (total > MAX_TOTAL_BYTES) {
            problems.push(`the expert is larger than ${MAX_TOTAL_BYTES / 1_000_000} MB in all`);
            return;
          }
          files.set(name, readFileSync(full));
        }
      } else {
        problems.push(`${name}: not an ordinary file`);
      }
    }
  };
  walk(root);
  for (const name of files.keys()) {
    if (name !== 'manifest.json' && !name.startsWith('content/')) {
      problems.push(`${name}: only manifest.json and content/ belong in an expert`);
    }
  }
  return { files, problems };
}

function issues(error: z.ZodError, prefix: string): string[] {
  return error.issues.map((issue) => {
    const where = [prefix, ...issue.path.map(String)].filter((p) => p !== '').join('.');
    return `${where === '' ? 'file' : where}: ${issue.message}`;
  });
}

function parseJson(text: string): { value: unknown } | { error: string } {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'not valid JSON' };
  }
}

function readSchema(
  files: Map<string, Buffer>,
  path: string,
  problems: string[],
  requireObject = true,
): ExpertField | null {
  const bytes = files.get(`content/${path}`);
  if (!bytes) {
    problems.push(`${path}: file is missing`);
    return null;
  }
  const json = parseJson(bytes.toString('utf8'));
  if ('error' in json) {
    problems.push(`${path}: ${json.error}`);
    return null;
  }
  const parsed = expertFieldSchema.safeParse(json.value);
  if (!parsed.success) {
    problems.push(...issues(parsed.error, path));
    return null;
  }
  if (requireObject && parsed.data.type !== 'object') {
    problems.push(`${path}: the top level must be an object`);
    return null;
  }
  return parsed.data;
}

/** Whether a field, or one inside it, asks for one of the owner's documents. */
function asksForDocument(field: ExpertField): boolean {
  const inside = [...Object.values(field.properties ?? {}), ...(field.items ? [field.items] : [])];
  return field.view === 'document' || inside.some(asksForDocument);
}

const isNumber = (field: ExpertField | undefined): boolean =>
  field?.type === 'integer' || field?.type === 'number';

/** Everything one schema cannot say: references between the parts of an expert. */
function crossCheck(
  manifest: ExpertManifest,
  schemas: LoadedExpert['schemas'],
  reports: ExpertReport[],
  settings: ExpertField | null,
): string[] {
  const problems: string[] = [];
  const taskIds = manifest.tasks.map((t) => t.id);
  const seen = new Set<string>();
  for (const id of taskIds) {
    if (seen.has(id)) {
      problems.push(`tasks: the id "${id}" is used twice`);
    }
    seen.add(id);
  }

  for (const task of manifest.tasks) {
    const input = schemas[task.id]?.input;
    const inputFields = input?.properties ?? {};
    const outgoing = task.effects.some((e) => OUTGOING_EFFECTS.includes(e));
    if (outgoing && task.target === undefined) {
      problems.push(`task ${task.id}: an effect that leaves the laptop needs a target`);
    }
    if (input) {
      for (const exact of task.exact) {
        const name = exact.slice('input.'.length);
        if (!(name in inputFields)) {
          problems.push(`task ${task.id}: exact names ${exact}, which the input does not have`);
        }
      }
      for (const [, reference] of (task.target ?? '').matchAll(/\{([^}]*)\}/g)) {
        const key = reference ?? '';
        if (key === 'today' || key === 'content' || (key === 'item' && task.each)) {
          continue;
        }
        const match = /^input\.([a-z][a-z0-9_]*)$/.exec(key);
        if (!match || !((match[1] ?? '') in inputFields)) {
          problems.push(`task ${task.id}: target uses {${key}}, which does not exist`);
        }
      }
    }
  }

  for (const task of manifest.tasks) {
    if (!task.each) {
      continue;
    }
    const bound = schemas[task.id]?.input.properties?.[task.each.max.slice('input.'.length)];
    if (bound?.type !== 'integer' || bound.maximum === undefined) {
      problems.push(`task ${task.id}: each.max must name a whole number with a maximum`);
    }
    if (!(task.target ?? '').includes('{item}')) {
      problems.push(`task ${task.id}: a task with "each" needs {item} in its target`);
    }
  }

  for (const task of manifest.tasks) {
    const { input, result } = schemas[task.id] ?? {};
    if ([input, result].some((s) => s && asksForDocument(s))) {
      problems.push(`task ${task.id}: a document is chosen in the settings, not in a form`);
    }
    if (task.follow !== undefined) {
      const name = task.follow.slice('input.'.length);
      if (input?.properties?.[name]?.format !== 'uri' || !input.required?.includes(name)) {
        problems.push(`task ${task.id}: follow must name a required link of the form`);
      }
      if (task.each) {
        problems.push(`task ${task.id}: a task cannot have both "follow" and "each"`);
      }
    }
    for (const upload of task.uploads) {
      const field = settings?.properties?.[upload.slice('settings.'.length)];
      if (field?.type !== 'string' || field.view !== 'document') {
        problems.push(`task ${task.id}: uploads names ${upload}, which is not a document setting`);
      }
    }
    if (task.uploads.length > 0 && !task.effects.includes('disclose')) {
      problems.push(`task ${task.id}: giving a file away needs the effect disclose`);
    }
    if (task.uploads.length > 0 && !manifest.capabilities.includes('documents.read')) {
      problems.push(`task ${task.id}: giving a file away needs the capability documents.read`);
    }
  }

  for (const task of manifest.tasks) {
    if (task.news === undefined) {
      continue;
    }
    if (task.effects.length !== 1 || task.effects[0] !== 'observe') {
      problems.push(`task ${task.id}: news belongs only to a task whose only effect is observe`);
    }
    const list = schemas[task.id]?.result.properties?.[task.news.items];
    if (list?.type !== 'array' || list.items?.type !== 'object') {
      problems.push(
        `task ${task.id}: news names ${task.news.items}, which is not a list in the result`,
      );
      continue;
    }
    const fields = list.items.properties ?? {};
    const wanted = [
      task.news.address,
      task.news.title,
      ...(task.news.line === undefined ? [] : [task.news.line]),
      ...(task.news.changes === undefined ? [] : [task.news.changes]),
    ];
    for (const name of wanted) {
      if (fields[name]?.type !== 'string') {
        problems.push(
          `task ${task.id}: news names ${name}, which is not text in each item of ${task.news.items}`,
        );
      }
    }
  }

  const effects = new Set<ExpertEffect>(manifest.tasks.flatMap((t) => t.effects));
  for (const [index, action] of manifest.final_actions.entries()) {
    if (!effects.has(action.effect)) {
      problems.push(`final_actions.${index}: no task has the effect ${action.effect}`);
    }
    if (!/[^*\s]/.test(action.name)) {
      problems.push(`final_actions.${index}: the name needs words, not only "*"`);
    }
  }
  const checkSuggestion = (effect: string, rule: object, where: string): void => {
    const mode = (rule as { mode: string }).mode;
    if (effect === 'commit' && mode === 'alone') {
      problems.push(`${where}: signing or accepting can never be alone`);
    }
    const allowed = controlsFor(effect as ExpertEffect | 'outgoing') as string[];
    for (const key of Object.keys(rule)) {
      if (key !== 'effect' && key !== 'mode' && !allowed.includes(key)) {
        problems.push(`${where}: ${effect} has no control "${key}"`);
      }
    }
  };
  for (const [index, suggestion] of manifest.suggested_limits.entries()) {
    const where = `suggested_limits.${index}`;
    if (suggestion.effect !== 'outgoing' && !effects.has(suggestion.effect)) {
      problems.push(`${where}: no task has the effect ${suggestion.effect}`);
    }
    checkSuggestion(suggestion.effect, suggestion, where);
  }

  const reportIds = new Set<string>();
  for (const report of reports) {
    if (reportIds.has(report.id)) {
      problems.push(`reports: the id "${report.id}" is used twice`);
    }
    reportIds.add(report.id);
    for (const [index, block] of report.blocks.entries()) {
      problems.push(
        ...checkBlock(manifest, schemas, `report ${report.id}, block ${index + 1}`, block),
      );
    }
  }
  return problems;
}

type Block = ExpertReport['blocks'][number];

function checkBlock(
  manifest: ExpertManifest,
  schemas: LoadedExpert['schemas'],
  where: string,
  block: Block,
): string[] {
  const problems: string[] = [];
  if (block.type === 'text') {
    return problems;
  }
  if (block.type === 'limit') {
    if (!manifest.tasks.some((t) => t.effects.includes(block.effect))) {
      problems.push(`${where}: no task has the effect ${block.effect}`);
    }
    return problems;
  }
  const taskId = block.task;
  if (taskId !== undefined && !manifest.tasks.some((t) => t.id === taskId)) {
    problems.push(`${where}: names the task "${taskId}", which this expert does not have`);
    return problems;
  }
  const results = (taskId ? [taskId] : manifest.tasks.map((t) => t.id)).map(
    (id) => schemas[id]?.result.properties ?? {},
  );
  const hasField = (name: string): boolean => results.some((r) => name in r);
  const numeric = (name: string): boolean => results.some((r) => isNumber(r[name]));

  if (block.source === 'ledger') {
    const calendar = (name: string | undefined, kind: string): void => {
      if (name !== undefined && name !== 'amount') {
        problems.push(`${where}: ${kind} "${name}" is not a number of the ledger (use "amount")`);
      }
    };
    if (block.type === 'number') {
      for (const name of [block.sum, block.average, block.smallest, block.largest]) {
        calendar(name, 'the figure');
      }
    }
    if (block.type === 'chart') {
      calendar(block.sum, 'sum');
      if (!CALENDAR.includes(block.by)) {
        problems.push(`${where}: a ledger chart can only be by day, week or month`);
      }
    }
    if (block.type === 'table') {
      for (const column of block.columns) {
        if (!(LEDGER_COLUMNS as readonly string[]).includes(column)) {
          problems.push(`${where}: the ledger has no column "${column}"`);
        }
      }
    }
  } else {
    if (block.type === 'number') {
      const named = [block.sum, block.average, block.smallest, block.largest].filter(
        (n): n is string => n !== undefined,
      );
      for (const name of named) {
        if (!numeric(name)) {
          problems.push(`${where}: "${name}" is not a number in the result`);
        }
      }
    }
    if (block.type === 'chart') {
      if (block.sum !== undefined && !numeric(block.sum)) {
        problems.push(`${where}: "${block.sum}" is not a number in the result`);
      }
      const choice = results.some((r) => r[block.by]?.enum !== undefined);
      if (!CALENDAR.includes(block.by) && !choice) {
        problems.push(`${where}: "${block.by}" is not day, week, month or a choice field`);
      }
    }
    if (block.type === 'table') {
      for (const column of block.columns) {
        if (!hasField(column)) {
          problems.push(`${where}: the result has no field "${column}"`);
        }
      }
    }
    if (block.type === 'cards') {
      for (const name of [block.heading, ...block.details, ...(block.link ? [block.link] : [])]) {
        if (!hasField(name)) {
          problems.push(`${where}: the result has no field "${name}"`);
        }
      }
    }
  }
  if (block.type === 'number') {
    const set = [block.sum, block.average, block.smallest, block.largest].filter(
      (n) => n !== undefined,
    );
    if (set.length > 1) {
      problems.push(`${where}: use only one of sum, average, smallest and largest`);
    }
  }
  return problems;
}

function hashOf(files: Map<string, Buffer>): string {
  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    hash.update(`${name}\n`).update(
      createHash('sha256')
        .update(files.get(name) ?? '')
        .digest(),
    );
  }
  return hash.digest('hex');
}

/** Reads and checks one expert folder. Never throws for a bad expert: it says what is wrong. */
export function loadExpertFolder(root: string): LoadResult {
  let collected: Collected;
  try {
    if (lstatSync(root).isSymbolicLink()) {
      return { ok: false, problems: ['the expert folder is a link'] };
    }
    collected = collect(root);
  } catch (error) {
    return { ok: false, problems: [`cannot read the folder: ${String(error)}`] };
  }
  return loadExpertFiles(collected.files, collected.problems);
}

/** Checks the files of one expert, wherever they come from. */
export function loadExpertFiles(files: Map<string, Buffer>, found: string[] = []): LoadResult {
  const problems = [...found];
  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) {
    return { ok: false, problems: [...problems, 'manifest.json is missing'] };
  }
  const json = parseJson(manifestBytes.toString('utf8'));
  if ('error' in json) {
    return { ok: false, problems: [...problems, `manifest.json: ${json.error}`] };
  }
  const container = containerSchema.safeParse(json.value);
  if (!container.success) {
    return { ok: false, problems: [...problems, ...issues(container.error, 'manifest')] };
  }
  const manifest = container.data.expert;

  if (!files.has('content/instructions.md')) {
    problems.push('content/instructions.md is missing');
  }
  const schemas: LoadedExpert['schemas'] = {};
  for (const task of manifest.tasks) {
    const input = readSchema(files, task.input, problems);
    const result = readSchema(files, task.result, problems);
    if (input && result) {
      schemas[task.id] = { input, result };
    }
  }
  const settings = manifest.settings ? readSchema(files, manifest.settings, problems) : null;
  const reports: ExpertReport[] = [];
  for (const path of manifest.reports) {
    const bytes = files.get(`content/${path}`);
    if (!bytes) {
      problems.push(`${path}: file is missing`);
      continue;
    }
    const parsed = parseJson(bytes.toString('utf8'));
    if ('error' in parsed) {
      problems.push(`${path}: ${parsed.error}`);
      continue;
    }
    const report = expertReportSchema.safeParse(parsed.value);
    if (report.success) {
      reports.push(report.data);
    } else {
      problems.push(...issues(report.error, path));
    }
  }
  if (problems.length === 0) {
    problems.push(...crossCheck(manifest, schemas, reports, settings));
  }
  if (problems.length > 0) {
    return { ok: false, problems };
  }
  return {
    ok: true,
    files,
    expert: {
      manifest,
      contentHash: hashOf(files),
      instructions: files.get('content/instructions.md')?.toString('utf8') ?? '',
      schemas,
      settings,
      reports,
    },
  };
}
