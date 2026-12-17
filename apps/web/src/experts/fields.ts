import type { ExpertField } from '@alter-ego/shared';
import { formatMinorAmount, parseMinor } from './money';

/**
 * Which control draws a field, and how the owner's input becomes the value the
 * server expects. The type and the optional `view` decide; no name of an expert
 * appears here.
 */

export type ControlKind =
  | 'text'
  | 'email'
  | 'long_text'
  | 'number'
  | 'date'
  | 'money'
  | 'toggle'
  | 'choice'
  | 'list'
  | 'link'
  | 'document'
  | 'table'
  | 'cards'
  | 'group'
  | 'unsupported';

const MAX_DEPTH = 4;

function isScalar(field: ExpertField | undefined): boolean {
  return (
    field !== undefined &&
    (field.type === 'string' ||
      field.type === 'integer' ||
      field.type === 'number' ||
      field.type === 'boolean')
  );
}

/** The control for a field. Anything this version does not know is `unsupported`. */
export function controlFor(field: ExpertField, depth = 0): ControlKind {
  if (depth > MAX_DEPTH) return 'unsupported';
  switch (field.type) {
    case 'string':
      if (field.enum && field.enum.length > 0) return 'choice';
      if (field.format === 'date') return 'date';
      if (field.format === 'uri') return 'link';
      if (field.format === 'email') return 'email';
      if (field.view === 'long_text') return 'long_text';
      if (field.view === 'document') return 'document';
      return 'text';
    case 'integer':
    case 'number':
      return field.view === 'money' && field.type === 'integer' ? 'money' : 'number';
    case 'boolean':
      return 'toggle';
    case 'array': {
      const item = field.items;
      if (!item) return 'unsupported';
      if (item.type === 'object') {
        if (!item.properties || Object.keys(item.properties).length === 0) return 'unsupported';
        return field.view === 'cards' ? 'cards' : 'table';
      }
      return isScalar(item) ? 'list' : 'unsupported';
    }
    case 'object':
      return field.properties && Object.keys(field.properties).length > 0 ? 'group' : 'unsupported';
    default:
      return 'unsupported';
  }
}

/** `order_number` becomes `Order number`. */
export function humanize(name: string): string {
  const text = name.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function labelOf(name: string, field: ExpertField): string {
  return field.title && field.title.trim() !== '' ? field.title : humanize(name);
}

/* ------------------------------- the draft -------------------------------- */

/**
 * What the form holds while the owner types: text for text, number and money
 * (so half-typed numbers survive), booleans, lists of text, and rows.
 */
export type Draft = string | boolean | Draft[] | { [key: string]: Draft };
export type DraftObject = { [key: string]: Draft };

function scalarDraft(field: ExpertField, value: unknown): Draft {
  if (field.type === 'boolean') return typeof value === 'boolean' ? value : false;
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') {
    return field.view === 'money' ? formatMinorAmount(value, field.currency) : String(value);
  }
  return typeof value === 'string' ? value : '';
}

/** A draft for a field from a stored value (settings) or from the schema's default. */
export function toDraft(field: ExpertField, value: unknown, depth = 0): Draft {
  const kind = controlFor(field, depth);
  switch (kind) {
    case 'group': {
      const stored = isRecord(value) ? value : {};
      return objectDraft(field, stored, depth + 1);
    }
    case 'list': {
      const items = Array.isArray(value) ? value : [];
      return items.filter((v) => typeof v === 'string' || typeof v === 'number').map(String);
    }
    case 'table':
    case 'cards': {
      const rows = Array.isArray(value) ? value : [];
      const item = field.items;
      if (!item) return [];
      return rows
        .filter(isRecord)
        .map((row) => objectDraft(item, row, depth + 1))
        .filter((row): row is DraftObject => typeof row === 'object' && !Array.isArray(row));
    }
    case 'unsupported':
      return '';
    default:
      return scalarDraft(field, value === undefined ? field.default : value);
  }
}

function objectDraft(field: ExpertField, stored: Record<string, unknown>, depth: number): Draft {
  const out: DraftObject = {};
  for (const [name, child] of Object.entries(field.properties ?? {})) {
    out[name] = toDraft(child, stored[name], depth);
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The draft of a whole schema, filled with the schema's defaults or stored values. */
export function initialDraft(schema: ExpertField, values?: Record<string, unknown>): DraftObject {
  const draft = toDraft(schema, values ?? {});
  return typeof draft === 'object' && !Array.isArray(draft) ? draft : {};
}

/* --------------------------------- output --------------------------------- */

export interface ConvertResult {
  value: Record<string, unknown>;
  /** Messages by field path, such as `answers.0.answer`, for input that cannot be read. */
  errors: Record<string, string>;
}

/** Turns a draft into the JSON the server validates. Empty optional fields are left out. */
export function toInput(schema: ExpertField, draft: DraftObject): ConvertResult {
  const errors: Record<string, string> = {};
  const value = objectValue(schema, draft, '', errors, 0);
  return { value: value ?? {}, errors };
}

function objectValue(
  field: ExpertField,
  draft: Draft | undefined,
  path: string,
  errors: Record<string, string>,
  depth: number,
): Record<string, unknown> | undefined {
  if (typeof draft !== 'object' || Array.isArray(draft)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [name, child] of Object.entries(field.properties ?? {})) {
    const here = path === '' ? name : `${path}.${name}`;
    const v = fieldValue(child, draft[name], here, errors, depth + 1);
    if (v !== undefined) out[name] = v;
  }
  return out;
}

function fieldValue(
  field: ExpertField,
  draft: Draft | undefined,
  path: string,
  errors: Record<string, string>,
  depth: number,
): unknown {
  const kind = controlFor(field, depth);
  if (draft === undefined) return undefined;
  switch (kind) {
    case 'toggle':
      return typeof draft === 'boolean' ? draft : undefined;
    case 'number': {
      if (typeof draft !== 'string' || draft.trim() === '') return undefined;
      const n = Number(draft.trim().replace(',', '.'));
      if (!Number.isFinite(n)) {
        errors[path] = 'Enter a number.';
        return undefined;
      }
      if (field.type === 'integer' && !Number.isInteger(n)) {
        errors[path] = 'Enter a whole number.';
        return undefined;
      }
      return n;
    }
    case 'money': {
      if (typeof draft !== 'string' || draft.trim() === '') return undefined;
      const parsed = parseMinor(draft, field.currency);
      if (!parsed.ok) {
        errors[path] = parsed.message;
        return undefined;
      }
      return parsed.minor;
    }
    case 'list': {
      if (!Array.isArray(draft)) return undefined;
      const items = draft
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter((v) => v !== '');
      if (items.length === 0) return undefined;
      return field.items?.type === 'string' ? items : items.map(Number).filter(Number.isFinite);
    }
    case 'table':
    case 'cards': {
      if (!Array.isArray(draft) || !field.items) return undefined;
      const rows: Record<string, unknown>[] = [];
      draft.forEach((row, index) => {
        const value = objectValue(
          field.items as ExpertField,
          row,
          `${path}.${index}`,
          errors,
          depth + 1,
        );
        if (value && Object.keys(value).length > 0) rows.push(value);
      });
      return rows.length > 0 ? rows : undefined;
    }
    case 'group': {
      const value = objectValue(field, draft, path, errors, depth);
      return value && Object.keys(value).length > 0 ? value : undefined;
    }
    case 'unsupported':
      return undefined;
    default:
      return typeof draft === 'string' && draft.trim() !== '' ? draft : undefined;
  }
}

/** Leaves out the messages of fields that are still empty: nobody got them wrong yet. */
export function withoutEmpty(
  errors: Record<string, string>,
  draft: DraftObject,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors).filter(([path]) => {
      const value = draft[path.split(/[.[]/)[0] ?? path];
      return !(
        value === undefined ||
        value === null ||
        value === '' ||
        (Array.isArray(value) && value.length === 0)
      );
    }),
  );
}

/** Parse messages and server messages together, keyed by field path. */
export function mergeErrors(
  local: Record<string, string>,
  server: Record<string, string>,
): Record<string, string> {
  return { ...server, ...local };
}
