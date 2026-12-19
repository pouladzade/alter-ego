import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Passwords and secrets: the only things the app encrypts                    */
/* Specification: tasks/20-passwords-and-secrets.md, docs/26 "Encryption".     */
/* -------------------------------------------------------------------------- */

/** Whether the vault exists and whether its key is open in this running app. */
export const secretsStatusSchema = z.object({
  setUp: z.boolean(),
  open: z.boolean(),
});
export type SecretsStatus = z.infer<typeof secretsStatusSchema>;

/** One entry as listed. Name and site are readable; the values never appear here. */
export const secretEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  site: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SecretEntry = z.infer<typeof secretEntrySchema>;

/** GET /api/secrets. Works while locked: names only. */
export const secretsViewSchema = z.object({
  status: secretsStatusSchema,
  entries: z.array(secretEntrySchema),
});
export type SecretsView = z.infer<typeof secretsViewSchema>;

const passphrase = z.string().min(1).max(1000);

/** POST /api/secrets/setup: the owner's sign-in passphrase. */
export const secretsSetupInputSchema = z.strictObject({ passphrase });
export type SecretsSetupInput = z.infer<typeof secretsSetupInputSchema>;

/** The recovery code, returned once by setup and never again. */
export const secretsSetupResultSchema = z.object({
  recoveryCode: z.string(),
  status: secretsStatusSchema,
});
export type SecretsSetupResult = z.infer<typeof secretsSetupResultSchema>;

/** POST /api/secrets/unlock: the sign-in passphrase or the recovery code. */
export const secretsUnlockInputSchema = z.union([
  z.strictObject({ passphrase }),
  z.strictObject({ recoveryCode: z.string().min(1).max(200) }),
]);
export type SecretsUnlockInput = z.infer<typeof secretsUnlockInputSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

/** A website the secret belongs to: kept as written, https or a bare host. */
const site = z
  .string()
  .trim()
  .max(300)
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

/** POST /api/secrets. Only `secret` is required besides the name. */
export const secretInputSchema = z.strictObject({
  name: z.string().trim().min(1, 'Give it a name.').max(120),
  site,
  username: optionalText(300),
  secret: z.string().min(1, 'The password or secret is empty.').max(4000),
  note: optionalText(2000),
});
export type SecretInput = z.input<typeof secretInputSchema>;

/** PUT /api/secrets/:id. A missing or empty `secret` keeps the stored one. */
export const secretUpdateSchema = secretInputSchema.extend({
  secret: z.string().max(4000).optional(),
});
export type SecretUpdate = z.input<typeof secretUpdateSchema>;

/** POST /api/secrets/:id/reveal: the sealed part, only while the vault is open. */
export const secretValueSchema = z.object({
  username: z.string().nullable(),
  secret: z.string(),
  note: z.string().nullable(),
});
export type SecretValue = z.infer<typeof secretValueSchema>;
