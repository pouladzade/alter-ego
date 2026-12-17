import type { ExpertField } from '@alter-ego/shared';

export type FieldCheck =
  { ok: true; value: Record<string, unknown> } | { ok: false; errors: Record<string, string> };

const DEFAULT_MAX_TEXT = 20_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validDate(text: string): boolean {
  if (!DATE.test(text)) {
    return false;
  }
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(text);
}

function validUri(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Returns the checked value (with defaults filled in) or a message. */
function check(field: ExpertField, value: unknown): { value: unknown } | { error: string } {
  switch (field.type) {
    case 'string': {
      if (typeof value !== 'string') {
        return { error: 'must be text' };
      }
      if (value.length < (field.minLength ?? 0)) {
        return { error: `must have at least ${field.minLength} characters` };
      }
      if (value.length > (field.maxLength ?? DEFAULT_MAX_TEXT)) {
        return { error: `must have at most ${field.maxLength ?? DEFAULT_MAX_TEXT} characters` };
      }
      if (field.enum && !field.enum.includes(value)) {
        return { error: `must be one of: ${field.enum.join(', ')}` };
      }
      if (field.format === 'email' && !EMAIL.test(value)) {
        return { error: 'must be an email address' };
      }
      if (field.format === 'date' && !validDate(value)) {
        return { error: 'must be a date as YYYY-MM-DD' };
      }
      if (field.format === 'uri' && !validUri(value)) {
        return { error: 'must be a web address' };
      }
      return { value };
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { error: 'must be a number' };
      }
      if (field.type === 'integer' && !Number.isInteger(value)) {
        return { error: 'must be a whole number' };
      }
      if (field.minimum !== undefined && value < field.minimum) {
        return { error: `must be at least ${field.minimum}` };
      }
      if (field.maximum !== undefined && value > field.maximum) {
        return { error: `must be at most ${field.maximum}` };
      }
      return { value };
    }
    case 'boolean':
      return typeof value === 'boolean' ? { value } : { error: 'must be yes or no' };
    case 'array': {
      if (!Array.isArray(value)) {
        return { error: 'must be a list' };
      }
      if (value.length < (field.minItems ?? 0)) {
        return { error: `needs at least ${field.minItems} entries` };
      }
      if (value.length > (field.maxItems ?? 500)) {
        return { error: `allows at most ${field.maxItems ?? 500} entries` };
      }
      const items: unknown[] = [];
      for (const [index, entry] of value.entries()) {
        if (!field.items) {
          items.push(entry);
          continue;
        }
        const checked = check(field.items, entry);
        if ('error' in checked) {
          return { error: `entry ${index + 1}: ${checked.error}` };
        }
        items.push(checked.value);
      }
      return { value: items };
    }
    case 'object': {
      if (!isRecord(value)) {
        return { error: 'must be an object' };
      }
      const result = checkObject(field, value);
      if (!result.ok) {
        const [name, message] = Object.entries(result.errors)[0] ?? ['', 'is not valid'];
        return { error: `${name}: ${message}` };
      }
      return { value: result.value };
    }
  }
}

/** Checks an object against an object schema. Unknown fields are refused; defaults are filled in. */
export function checkObject(schema: ExpertField, value: Record<string, unknown>): FieldCheck {
  const properties = schema.properties ?? {};
  const errors: Record<string, string> = {};
  const out: Record<string, unknown> = {};
  for (const name of Object.keys(value)) {
    if (!(name in properties)) {
      errors[name] = 'is not a field here';
    }
  }
  for (const [name, field] of Object.entries(properties)) {
    const given = value[name];
    if (given === undefined || given === null) {
      if (field.default !== undefined) {
        out[name] = field.default;
      } else if ((schema.required ?? []).includes(name)) {
        errors[name] = 'is required';
      }
      continue;
    }
    const checked = check(field, given);
    if ('error' in checked) {
      errors[name] = checked.error;
    } else {
      out[name] = checked.value;
    }
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value: out };
}
