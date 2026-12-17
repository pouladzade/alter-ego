import { z } from 'zod';

/** A model that the signed-in Claude Code offers. */
export interface ModelOption {
  id: string;
  name: string;
  description: string;
  /** Not the newest of its kind. */
  older: boolean;
}

/** How Claude Code is signed in: `api_key` costs money per use, `unknown` means it gave no answer. */
export type ClaudeLogin = 'subscription' | 'api_key' | 'signed_out' | 'missing' | 'unknown';

const modelId = z.string().min(1).max(100);

/** PUT /api/models. `null` means: use the standard model (chat, experts) or the same as all experts. */
export const modelChoiceSchema = z.strictObject({
  chat: modelId.nullable(),
  experts: modelId.nullable(),
  /** A model of its own for single experts, by expert id. */
  each: z.record(z.string().max(100), modelId),
});
export type ModelChoice = z.infer<typeof modelChoiceSchema>;

export interface ModelsView {
  login: ClaudeLogin;
  /** The plan as Claude names it, such as "Claude Max". */
  plan: string | null;
  /** An API key lies where the app was started. The app never uses it. */
  keyIgnored: boolean;
  models: ModelOption[];
  /** What is used when nothing is chosen. */
  standard: string;
  chosen: ModelChoice;
}
