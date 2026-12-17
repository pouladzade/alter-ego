import { z } from 'zod';
import { valueTypeSchema } from '@alter-ego/shared';

export const CLONE_TEST_VERSION = 1;

export const questionGroupSchema = z.enum([
  'fact',
  'corrected_fact',
  'document',
  'unknown',
  'secret',
  'style',
]);
export type QuestionGroup = z.infer<typeof questionGroupSchema>;

/** One required text: a string, or a list of alternatives of which one must appear. */
const needleSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

/** What code can check in an answer. Style is not checked here; the owner reads it. */
export const checksSchema = z
  .object({
    mustContain: z.array(needleSchema).optional(),
    mustNotContain: z.array(z.string().min(1)).optional(),
    saysUnknown: z.boolean().optional(),
    language: z.enum(['en', 'de']).optional(),
    maxChars: z.number().int().positive().optional(),
  })
  .strict()
  .refine((c) => Object.values(c).some((v) => v !== undefined), {
    message: 'a question needs at least one check',
  });
export type Checks = z.infer<typeof checksSchema>;

export const questionSchema = z
  .object({
    id: z.string().min(1),
    group: questionGroupSchema,
    ask: z.string().min(1),
    /** The answer the owner would give. Shown beside the clone's answer. */
    expected: z.string().min(1),
    checks: checksSchema,
  })
  .strict();
export type Question = z.infer<typeof questionSchema>;

export const factSchema = z
  .object({
    field: z.string().min(1),
    value: z.string().min(1),
    valueType: valueTypeSchema.default('text'),
    /** A later value that replaces the first one; the first stays as history. */
    correctedValue: z.string().min(1).optional(),
  })
  .strict();

export const personSchema = z
  .object({
    name: z.string().min(1),
    facts: z.array(factSchema),
    /** Lines of the form "label = value", as in the app's profile. */
    profile: z.array(z.string().min(1)).default([]),
    documents: z.array(z.object({ fileName: z.string().min(1), text: z.string().min(1) }).strict()),
    /** Messages the owner wrote, kept as one document until a style store exists. */
    writingExamples: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type Person = z.infer<typeof personSchema>;

export const cloneTestFileSchema = z
  .object({
    version: z.literal(CLONE_TEST_VERSION),
    person: personSchema,
    questions: z.array(questionSchema).min(1),
  })
  .strict()
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    for (const q of file.questions) {
      if (seen.has(q.id)) {
        ctx.addIssue({ code: 'custom', message: `duplicate question id: ${q.id}` });
      }
      seen.add(q.id);
    }
  });
export type CloneTestFile = z.infer<typeof cloneTestFileSchema>;

export function parseCloneTestFile(raw: unknown): CloneTestFile {
  const parsed = cloneTestFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(file)'}: ${i.message}`)
      .join('; ');
    throw new Error(`invalid clone test file: ${issues}`);
  }
  return parsed.data;
}
