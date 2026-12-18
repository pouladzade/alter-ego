import { Inject, Injectable } from '@nestjs/common';
import type {
  DocumentEnding,
  DocumentRecord,
  DocumentReview,
  DocumentSet,
  DocumentSetMissingResponse,
  DocumentType,
  DocumentTypesResponse,
  DocumentsEndingResponse,
} from '@alter-ego/shared';
import { documentRecordInputSchema } from '@alter-ego/shared';
import { AuditRepository, DocumentRecordRepository, VaultRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound, validation } from '../errors';
import type { DocumentCatalog } from './document-catalog';

/** DI token for the shipped types and sets, loaded once at start. */
export const DOCUMENT_CATALOG = 'DOCUMENT_CATALOG';

/** DI token for the clock, so tests can fix today. */
export const DOCUMENT_CLOCK = 'DOCUMENT_CLOCK';

/** What the model sees in place of a `never_model` value. */
export const HIDDEN = '(hidden)';

/** The days an "Ends soon" list looks ahead when nothing else is asked. */
export const DEFAULT_ENDING_DAYS = 90;

const YEAR_RE = /^\d{4}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** True for a real calendar date written `YYYY-MM-DD`. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Today on this computer, `YYYY-MM-DD`. */
export function localDay(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Whether a record's period belongs to the period a set is checked for. */
export function periodFits(
  set: DocumentSet,
  wanted: string | null,
  recordPeriod: string | null,
): boolean {
  if (set.for === 'none' || wanted === null) return true;
  if (recordPeriod === null) return false;
  // A month period such as 2025-03 counts for its year 2025.
  return set.for === 'year' ? recordPeriod.slice(0, 4) === wanted : recordPeriod === wanted;
}

/**
 * Document records: what each document is, its dates and fields, and the two
 * answers worked out from them on request: what a set is missing, and what
 * ends soon. Only confirmed records count for either.
 */
@Injectable()
export class DocumentRecordsService {
  constructor(
    @Inject(DocumentRecordRepository) private readonly records: DocumentRecordRepository,
    @Inject(VaultRepository) private readonly vault: VaultRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(DOCUMENT_CATALOG) private readonly catalog: DocumentCatalog,
    @Inject(DOCUMENT_CLOCK) private readonly clock: () => Date,
  ) {}

  types(ctx: AuthorizationContext): DocumentTypesResponse {
    requireOwner(ctx);
    return { types: this.catalog.types, sets: this.catalog.sets };
  }

  list(ctx: AuthorizationContext): DocumentRecord[] {
    requireOwner(ctx);
    return this.records.list();
  }

  /**
   * Creates or replaces the record of a document. From the screen it is
   * confirmed; from the clone it is proposed and waits for the owner.
   */
  save(
    ctx: AuthorizationContext,
    documentId: string,
    body: unknown,
    review: DocumentReview,
  ): DocumentRecord {
    requireOwner(ctx);
    const parsed = documentRecordInputSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? '';
      throw validation(
        /^[A-Z][^{}<>]*\.$/.test(message) ? message : 'Check the fields and try again.',
      );
    }
    if (!this.documentExists(documentId)) {
      throw notFound('document', documentId);
    }
    const input = parsed.data;
    const type = this.catalog.typeById.get(input.docType);
    if (!type) {
      this.denied(review, documentId, 'unknown type');
      throw validation('Choose one of the known types.');
    }
    const problem = this.problemWith(type, input);
    if (problem) {
      this.denied(review, documentId, problem);
      throw validation(problem);
    }
    const saved = this.records.save(
      {
        documentId,
        docType: type.id,
        groupName: input.groupName ?? type.group,
        title: input.title ?? null,
        issuer: input.issuer ?? null,
        issued: input.issued ?? null,
        validUntil: input.validUntil ?? null,
        period: input.period ?? null,
        fields: cleanFields(input.fields),
        review,
      },
      this.clock().toISOString(),
    );
    this.audit.record({
      actor: review === 'proposed' ? 'assistant' : 'owner',
      action: 'document_record.save',
      decision: 'allow',
      targetType: 'document',
      targetId: documentId,
      reason: review,
    });
    return saved;
  }

  remove(ctx: AuthorizationContext, documentId: string): boolean {
    requireOwner(ctx);
    const deleted = this.records.deleteForDocument(documentId);
    if (!deleted) {
      throw notFound('document record', documentId);
    }
    this.audit.record({
      actor: 'owner',
      action: 'document_record.delete',
      decision: 'allow',
      targetType: 'document',
      targetId: documentId,
      reason: null,
    });
    return true;
  }

  /** For each slot of a set: how many it needs, how many confirmed records fill it, what is missing. */
  missing(
    ctx: AuthorizationContext,
    setId: string,
    period: string | null,
  ): DocumentSetMissingResponse {
    requireOwner(ctx);
    const set = this.catalog.setById.get(setId);
    if (!set) {
      throw notFound('document set', setId);
    }
    const wanted = set.for === 'none' ? null : (period?.trim() ?? '');
    if (set.for === 'year' && !YEAR_RE.test(wanted ?? '')) {
      throw validation('Choose a year such as 2025.');
    }
    if (set.for === 'month' && !MONTH_RE.test(wanted ?? '')) {
      throw validation('Choose a month such as 2025-03.');
    }
    const today = localDay(this.clock());
    const confirmed = this.records.list().filter((record) => record.review === 'confirmed');
    const slots = set.slots.map((slot) => {
      const have = confirmed.filter(
        (record) =>
          slot.types.includes(record.docType) &&
          periodFits(set, wanted, record.period) &&
          (slot.validNow !== true || record.validUntil === null || record.validUntil >= today),
      ).length;
      return { label: slot.label, need: slot.min, have, missing: Math.max(0, slot.min - have) };
    });
    return { set, period: wanted, slots };
  }

  /** Confirmed records whose end date is within the days, or already past; nearest first. */
  ending(ctx: AuthorizationContext, days: number = DEFAULT_ENDING_DAYS): DocumentsEndingResponse {
    requireOwner(ctx);
    const window = Number.isInteger(days) && days >= 0 && days <= 3650 ? days : DEFAULT_ENDING_DAYS;
    const today = localDay(this.clock());
    const records: DocumentEnding[] = this.records
      .list()
      .filter((record) => record.review === 'confirmed' && record.validUntil !== null)
      .map((record) => ({ ...record, daysUntil: daysBetween(today, record.validUntil as string) }))
      .filter((record) => record.daysUntil <= window)
      .sort((a, b) => a.daysUntil - b.daysUntil);
    return { days: window, records };
  }

  /** A record as the model may see it: every `never_model` value replaced. */
  forModel(record: DocumentRecord): DocumentRecord {
    const type = this.catalog.typeById.get(record.docType);
    const fields = Object.fromEntries(
      Object.entries(record.fields).map(([name, value]) => {
        const field = type?.fields.find((f) => f.name === name);
        // A field the type does not know is hidden too: when in doubt, the model does not see it.
        return [name, field && field.class === 'normal' ? value : HIDDEN];
      }),
    );
    return { ...record, fields };
  }

  /** The record of each document, keyed by document id, as the model may see it. */
  recordsForModel(ctx: AuthorizationContext): Map<string, DocumentRecord> {
    return new Map(this.list(ctx).map((record) => [record.documentId, this.forModel(record)]));
  }

  private documentExists(documentId: string): boolean {
    return this.vault.listDocuments().some((doc) => doc.id === documentId);
  }

  private denied(review: DocumentReview, documentId: string, reason: string): void {
    this.audit.record({
      actor: review === 'proposed' ? 'assistant' : 'owner',
      action: 'document_record.save',
      decision: 'deny',
      targetType: 'document',
      targetId: documentId,
      reason,
    });
  }

  /** The first way the input does not fit its type, as a sentence for the owner; null when it fits. */
  private problemWith(
    type: DocumentType,
    input: ReturnType<typeof documentRecordInputSchema.parse>,
  ): string | null {
    for (const [label, value] of [
      ['issue date', input.issued],
      ['end date', input.validUntil],
    ] as const) {
      if (value && !isCalendarDate(value)) return `The ${label} is not a real date.`;
    }
    if (input.validUntil && !type.expires) {
      return `A ${type.name.toLowerCase()} has no end date.`;
    }
    const period = input.period ?? null;
    if (type.period === 'none' && period !== null) {
      return `A ${type.name.toLowerCase()} has no period.`;
    }
    if (type.period === 'year' && period !== null && !YEAR_RE.test(period)) {
      return 'Use a year such as 2025.';
    }
    if (type.period === 'month' && period !== null && !MONTH_RE.test(period)) {
      return 'Use a month such as 2025-03.';
    }
    for (const [name, raw] of Object.entries(input.fields ?? {})) {
      const value = raw.trim();
      if (value === '') continue;
      const field = type.fields.find((f) => f.name === name);
      if (!field) return `A ${type.name.toLowerCase()} has no field "${name}".`;
      if (field.kind === 'date' && !isCalendarDate(value)) {
        return `${field.label}: use the date as YYYY-MM-DD.`;
      }
      if (field.kind === 'number' && !/^-?\d+([.,]\d+)?$/.test(value)) {
        return `${field.label}: use a number.`;
      }
    }
    return null;
  }
}

/** Trimmed values, empty ones dropped. */
function cleanFields(fields: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fields ?? {})
      .map(([name, value]) => [name, value.trim()] as const)
      .filter(([, value]) => value !== ''),
  );
}
