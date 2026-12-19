import { z } from 'zod';
import { documentGroupSchema } from '@alter-ego/shared';
import type { AuthorizationContext } from '../authorization/authorization-context';
import type { DocumentRecordsService } from '../document-records/document-records.service';
import type { ToolSpec } from './assistant-tools';

/** The part of the records service the chat tools use. */
export type RecordsForChat = Pick<
  DocumentRecordsService,
  'forModel' | 'save' | 'missing' | 'ending'
>;

/**
 * The clone can describe a document and ask what is missing or ends soon. What
 * it writes is only proposed: the owner confirms it on the Documents page, and
 * only confirmed records count. A `never_model` value comes back as (hidden).
 */
export function buildDocumentRecordTools(
  ctx: AuthorizationContext,
  records: RecordsForChat,
): ToolSpec[] {
  return [
    {
      name: 'document_record_propose',
      writes: true,
      description:
        'Propose what a document is, from what you read in it: its type id (from documents_list or the types the owner uses, such as payslip@1 or de.wage-tax-certificate@1), dates as YYYY-MM-DD, a period (2025 or 2025-03) when the type has one, and its fields. It is saved as proposed; the owner confirms it on the Documents page. Never invent a value you did not read.',
      shape: {
        documentId: z.string().min(1),
        docType: z.string().min(1),
        groupName: documentGroupSchema.optional(),
        title: z.string().max(300).optional(),
        issuer: z.string().max(300).optional(),
        issued: z.string().optional().describe('YYYY-MM-DD'),
        validUntil: z.string().optional().describe('YYYY-MM-DD, only for types that end'),
        period: z.string().optional().describe('2025 or 2025-03, as the type says'),
        fields: z.record(z.string(), z.string()).optional(),
      },
      run: (args) => {
        const { documentId, ...input } = args;
        const saved = records.save(ctx, String(documentId), input, 'proposed');
        return {
          proposed: records.forModel(saved),
          confirm: 'The owner confirms it on the Documents page.',
        };
      },
    },
    {
      name: 'document_set_missing',
      description:
        'What is missing for a set of documents, worked out from the confirmed records. Sets: de.tax-return.employee@1 (for a year, such as 2025) and apartment-application@1 (no period).',
      shape: {
        setId: z.string().min(1),
        period: z.string().optional().describe('a year such as 2025 for a yearly set'),
      },
      run: (args) =>
        records.missing(
          ctx,
          String(args['setId']),
          typeof args['period'] === 'string' ? args['period'] : null,
        ),
    },
    {
      name: 'documents_ending',
      description:
        'Confirmed documents whose end date is within the given days, or already past, nearest first.',
      shape: { days: z.number().int().min(0).max(3650).default(90) },
      run: (args) => {
        const result = records.ending(ctx, typeof args['days'] === 'number' ? args['days'] : 90);
        return {
          ...result,
          records: result.records.map((record) => ({
            ...records.forModel(record),
            daysUntil: record.daysUntil,
          })),
        };
      },
    },
  ];
}
