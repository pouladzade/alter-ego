import type {
  DocumentGroup,
  DocumentRecord,
  DocumentRecordInput,
  DocumentType,
} from '@alter-ego/shared';

/** What the Describe form holds while the owner types; every value is text. */
export interface RecordDraft {
  docType: string;
  groupName: DocumentGroup;
  title: string;
  issuer: string;
  issued: string;
  validUntil: string;
  period: string;
  fields: Record<string, string>;
}

export const GROUP_LABELS: Record<DocumentGroup, string> = {
  work: 'Work',
  tax: 'Tax',
  finance: 'Finance',
  housing: 'Housing',
  identity: 'Identity',
  personal: 'Personal',
};

/** How the period is asked for, or null when the type has none. */
export interface PeriodInput {
  label: string;
  placeholder: string;
  pattern: string;
  hint: string;
}

/** The period field of a type: a year such as 2025 or a month such as 2025-03. */
export function periodInput(type: DocumentType | undefined): PeriodInput | null {
  if (!type || type.period === 'none') return null;
  return type.period === 'year'
    ? { label: 'Year', placeholder: '2025', pattern: '\\d{4}', hint: 'The year it is for.' }
    : {
        label: 'Month',
        placeholder: '2025-03',
        pattern: '\\d{4}-(0[1-9]|1[0-2])',
        hint: 'The month it is for, as year-month.',
      };
}

/** Whether the form asks for an end date. */
export function asksEndDate(type: DocumentType | undefined): boolean {
  return type?.expires === true;
}

/** The types for the select, in groups, each group in the order of GROUP_LABELS. */
export function typesByGroup(
  types: DocumentType[],
): Array<{ group: DocumentGroup; label: string; types: DocumentType[] }> {
  return (Object.keys(GROUP_LABELS) as DocumentGroup[])
    .map((group) => ({
      group,
      label: GROUP_LABELS[group],
      types: types
        .filter((type) => type.group === group)
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((entry) => entry.types.length > 0);
}

/** The form's starting values: the record when there is one, else the first type. */
export function draftFor(record: DocumentRecord | null, types: DocumentType[]): RecordDraft {
  if (record) {
    return {
      docType: record.docType,
      groupName: (record.groupName in GROUP_LABELS
        ? record.groupName
        : 'personal') as DocumentGroup,
      title: record.title ?? '',
      issuer: record.issuer ?? '',
      issued: record.issued ?? '',
      validUntil: record.validUntil ?? '',
      period: record.period ?? '',
      fields: { ...record.fields },
    };
  }
  const first = typesByGroup(types)[0]?.types[0];
  return {
    docType: first?.id ?? '',
    groupName: first?.group ?? 'personal',
    title: '',
    issuer: '',
    issued: '',
    validUntil: '',
    period: '',
    fields: {},
  };
}

/**
 * Another type was chosen: its group comes with it, and what the new type
 * cannot hold is dropped, so nothing hidden is saved by mistake.
 */
export function changeType(draft: RecordDraft, next: DocumentType): RecordDraft {
  const previousPeriod = draft.period;
  const keepsPeriod =
    next.period === 'year'
      ? /^\d{4}$/.test(previousPeriod)
      : next.period === 'month' && /^\d{4}-\d{2}$/.test(previousPeriod);
  return {
    ...draft,
    docType: next.id,
    groupName: next.group,
    validUntil: next.expires ? draft.validUntil : '',
    period: keepsPeriod ? previousPeriod : '',
    fields: Object.fromEntries(
      next.fields
        .filter((field) => draft.fields[field.name] !== undefined)
        .map((field) => [field.name, draft.fields[field.name] ?? '']),
    ),
  };
}

/** What is sent: only what the type asks for, empty values left out. */
export function draftToInput(draft: RecordDraft, type: DocumentType): DocumentRecordInput {
  const text = (value: string): string | null => (value.trim() === '' ? null : value.trim());
  const fields = Object.fromEntries(
    type.fields
      .map((field) => [field.name, (draft.fields[field.name] ?? '').trim()] as const)
      .filter(([, value]) => value !== ''),
  );
  return {
    docType: type.id,
    groupName: draft.groupName,
    title: text(draft.title),
    issuer: text(draft.issuer),
    issued: text(draft.issued),
    validUntil: type.expires ? text(draft.validUntil) : null,
    period: type.period === 'none' ? null : text(draft.period),
    fields,
  };
}

/** "ends in 47 days", "ends today", "ended 3 days ago". */
export function endsLabel(daysUntil: number): string {
  if (daysUntil === 0) return 'ends today';
  if (daysUntil === 1) return 'ends tomorrow';
  if (daysUntil > 1) return `ends in ${daysUntil} days`;
  if (daysUntil === -1) return 'ended yesterday';
  return `ended ${-daysUntil} days ago`;
}

/** One line for a document row: its type, then period and dates when there are any. */
export function recordLine(record: DocumentRecord, type: DocumentType | undefined): string {
  const parts = [record.title ?? type?.name ?? record.docType];
  if (record.title && type) parts.push(type.name);
  if (record.period) parts.push(record.period);
  if (record.issued) parts.push(`issued ${record.issued}`);
  if (record.validUntil) parts.push(`valid until ${record.validUntil}`);
  return parts.join(' · ');
}

/** Tax returns are made for the year before, so that is the year asked first. */
export function defaultYear(now: Date): string {
  return String(now.getFullYear() - 1);
}
