import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Effect ledger                                                              */
/*                                                                            */
/* One row per outgoing action (an application, an email). It is written      */
/* before the action happens and settled afterwards.                          */
/* -------------------------------------------------------------------------- */

export const effectStateSchema = z.enum([
  'reserved', // permit given, outcome not known yet
  'confirmed', // seen to have happened
  'unknown', // may have happened; never repeated automatically
  'failed', // certainly did not happen
]);
export type EffectState = z.infer<typeof effectStateSchema>;

/** The owner's answer for an unclear action: it was sent, or it was not. */
export const settleEffectInputSchema = z.object({ sent: z.boolean() });
