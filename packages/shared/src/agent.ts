import { z } from 'zod';
import { effectStateSchema } from './effect';
import type { ExpertIcon } from './expert';

/* -------------------------------------------------------------------------- */
/* Browser-first agent tasks                                                  */
/*                                                                            */
/* The app is the control plane (queue, limits, pause switch, action log). A  */
/* browser agent (Claude with Playwright tools, attached to the owner's       */
/* logged-in Chrome) pulls tasks, performs them in the browser, and reports   */
/* results. No Gmail API, OAuth, or LinkedIn API is involved.                 */
/* -------------------------------------------------------------------------- */

export const agentTaskKindSchema = z.enum([
  'linkedin_search',
  'linkedin_apply',
  'gmail_read',
  'gmail_send',
  /** A task of any expert, carried out from its files. The payload names the expert and task. */
  'expert_task',
]);
export type AgentTaskKind = z.infer<typeof agentTaskKindSchema>;

/** Kinds that change the outside world and therefore count against limits. */
export const SUBMISSION_KINDS: readonly AgentTaskKind[] = ['linkedin_apply', 'gmail_send'];

export const agentTaskStatusSchema = z.enum([
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]);
export type AgentTaskStatus = z.infer<typeof agentTaskStatusSchema>;

const httpsLinkedInUrl = z
  .string()
  .url()
  .refine((u) => {
    try {
      const url = new URL(u);
      return url.protocol === 'https:' && /(^|\.)linkedin\.com$/.test(url.hostname);
    } catch {
      return false;
    }
  }, 'must be an https://linkedin.com URL');

export const linkedinSearchPayloadSchema = z.object({
  keywords: z.string().min(1).max(200),
  location: z.string().max(200).default(''),
  easyApplyOnly: z.boolean().default(true),
});
export const linkedinApplyPayloadSchema = z.object({
  jobUrl: httpsLinkedInUrl,
  title: z.string().max(300).optional(),
  company: z.string().max(300).optional(),
  /** Owner-approved answers for screening questions, keyed by a short label. */
  answers: z.record(z.string().max(100), z.string().max(2000)).default({}),
});
export const gmailReadPayloadSchema = z.object({
  query: z.string().min(1).max(500),
  maxResults: z.number().int().min(1).max(50).default(10),
});
export const gmailSendPayloadSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(20_000),
  /** The owner's own words: it waits for the owner's button even where the limit lets email go alone. */
  askFirst: z.boolean().optional(),
});

/** What an `expert_task` holds. The input was checked against the form of the expert. */
export const expertTaskPayloadSchema = z.object({
  expert: z.string().min(1).max(60),
  task: z.string().min(1).max(60),
  input: z.record(z.string(), z.unknown()),
});
export type ExpertTaskPayload = z.infer<typeof expertTaskPayloadSchema>;
export interface ExpertTaskInput {
  kind: 'expert_task';
  payload: ExpertTaskPayload;
}

/** The fixed kinds. Tasks of experts start on the route of their expert, which checks the form. */
export const createAgentTaskInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('linkedin_search'), payload: linkedinSearchPayloadSchema }),
  z.object({ kind: z.literal('linkedin_apply'), payload: linkedinApplyPayloadSchema }),
  z.object({ kind: z.literal('gmail_read'), payload: gmailReadPayloadSchema }),
  z.object({ kind: z.literal('gmail_send'), payload: gmailSendPayloadSchema }),
]);
export type CreateAgentTaskInput = z.infer<typeof createAgentTaskInputSchema>;

export const agentTaskSchema = z.object({
  id: z.string(),
  kind: agentTaskKindSchema,
  status: agentTaskStatusSchema,
  payload: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  /** What the ledger says about the task's outgoing action; absent when there was none. */
  effectState: effectStateSchema.optional(),
  effectAt: z.string().optional(),
  /** When the owner allowed this one task although a limit asks first. */
  approvedAt: z.string().optional(),
  /** Why a queued task does not start on its own; absent when nothing holds it. */
  held: z
    .object({
      /** `ask`: a rule asks first. `limit`: a count is used up. `blocked`: never, an OK cannot help. */
      kind: z.enum(['ask', 'limit', 'blocked']),
      sentence: z.string(),
    })
    .optional(),
  /** A question of the running task that only the owner answers; absent when none waits. */
  question: z
    .object({
      id: z.string(),
      /** The exact words on the page. They come from a website: show them as plain text. */
      text: z.string(),
      askedAt: z.string(),
      /** When the clone answers by itself that it is an AI. */
      until: z.string(),
      /** The owner is writing the answer; the clone waits for it. */
      typing: z.boolean().optional(),
    })
    .optional(),
});

/** POST /api/agent/tasks/:id/question/answer: sent exactly as written. */
export const answerTaskQuestionInputSchema = z.object({
  answer: z.string().trim().min(1, 'Write your answer.').max(4000, 'The answer is too long.'),
});
export type AnswerTaskQuestionInput = z.infer<typeof answerTaskQuestionInputSchema>;

/** POST /api/agent/tasks/:id/question/hold: the owner sees the question, or is typing. */
export const holdTaskQuestionInputSchema = z.object({ typing: z.boolean() });
/** How an `expert_task` is shown; the server takes it from the expert's files. */
export interface TaskAbout {
  expert: string;
  expertName: string;
  icon: ExpertIcon;
  /** Title of the expert's task, such as "Connect with people". */
  title: string;
  input: { label: string; value: unknown }[];
}
export type AgentTask = z.infer<typeof agentTaskSchema> & { about?: TaskAbout };

export const agentSettingsSchema = z.object({
  paused: z.boolean(),
  pausedReason: z.string().nullable(),
  /** Max submissions (applications + emails) per UTC day. */
  dailyCap: z.number().int().min(0).max(500),
  /** Minimum seconds between two submissions (owner rule: about 60). */
  pacingSeconds: z.number().int().min(0).max(3600),
  /** After this many submissions in a row, take a break. */
  breakAfter: z.number().int().min(1).max(100),
  breakMinutes: z.number().int().min(0).max(240),
  /** Standing answers the agent uses to fill forms (work permit, start date, languages...). */
  profile: z.string().max(8000),
  /** Who the clone is, as the owner edited it; empty means the default character. */
  character: z.string().max(4000),
  updatedAt: z.string(),
});
export type AgentSettings = z.infer<typeof agentSettingsSchema>;

export const updateAgentSettingsInputSchema = z
  .object({
    paused: z.boolean(),
    dailyCap: z.number().int().min(0).max(500),
    pacingSeconds: z.number().int().min(0).max(3600),
    breakAfter: z.number().int().min(1).max(100),
    breakMinutes: z.number().int().min(0).max(240),
    profile: z.string().max(8000),
    character: z.string().max(4000),
  })
  .partial();
export type UpdateAgentSettingsInput = z.infer<typeof updateAgentSettingsInputSchema>;

/** Why `claim` returned no task. */
export const agentClaimBlockSchema = z.enum([
  'paused',
  'busy',
  'empty',
  'daily_cap',
  'pacing',
  'break',
  'needs_owner',
  'blocked',
]);
export type AgentClaimBlock = z.infer<typeof agentClaimBlockSchema>;

export const agentClaimResultSchema = z.object({
  task: agentTaskSchema.nullable(),
  blocked: agentClaimBlockSchema.nullable(),
  retryAfterSeconds: z.number().int().nullable(),
});
export type AgentClaimResult = Omit<z.infer<typeof agentClaimResultSchema>, 'task'> & {
  task: AgentTask | null;
};

export const completeAgentTaskInputSchema = z.object({
  result: z.record(z.string(), z.unknown()).default({}),
});
export const failAgentTaskInputSchema = z.object({
  error: z.string().min(1).max(2000),
  /** A site warning, CAPTCHA, or restriction notice: pauses the agent. */
  warning: z.boolean().default(false),
});

/* -------------------------------------------------------------------------- */
/* Agent event log                                                            */
/*                                                                            */
/* Every step the browser agent takes, and every owner chat message, is one   */
/* row in `agent_event`. The board renders these rows as a live timeline,     */
/* with errors surfaced prominently.                                          */
/* -------------------------------------------------------------------------- */

export const agentEventTypeSchema = z.enum([
  'owner', // chat message typed by the owner
  'assistant', // text the agent wrote
  'tool', // agent called a tool: text = tool name, data = input
  'tool_result', // tool output: text = short summary, data = details
  'status', // lifecycle: started, paused, stopped, task claimed/finished
  'error', // anything that went wrong: text = readable message
]);
export type AgentEventType = z.infer<typeof agentEventTypeSchema>;

export const agentEventSchema = z.object({
  id: z.number().int(), // autoincrement, defines order
  taskId: z.string().nullable(),
  at: z.string(), // ISO timestamp
  type: agentEventTypeSchema,
  text: z.string(),
  data: z.record(z.string(), z.unknown()).nullable(),
});
export type AgentEvent = z.infer<typeof agentEventSchema>;

export const agentChatInputSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  /** How the message was given; spoken messages are marked so the log shows it. */
  via: z.enum(['typed', 'voice']).optional(),
});

/** Text the owner pastes (resume, notes, an email) to fill the profile. */
export const profileImportInputSchema = z.object({
  text: z.string().trim().min(1).max(60000),
});
