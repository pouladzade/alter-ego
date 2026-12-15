import { z } from 'zod';
import type { AgentTask } from '@alter-ego/shared';
import { createAgentTaskInputSchema, updateAgentSettingsInputSchema } from '@alter-ego/shared';
import type { AuthorizationContext } from '../authorization/authorization-context';
import type { AgentRunner } from './agent.runner';
import type { AgentService } from './agent.service';

/** One capability the central agent can use. The same services back the manual screens. */
export interface ToolSpec {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  run: (args: Record<string, unknown>) => unknown;
}

function withoutProfile(settings: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'profile'));
}

function brief(task: AgentTask): Record<string, unknown> {
  return {
    id: task.id,
    kind: task.kind,
    status: task.status,
    payload: task.payload,
    result: task.result,
    error: task.error,
    createdAt: task.createdAt,
    finishedAt: task.finishedAt,
  };
}

/**
 * Builds the tool set for one owner-authenticated chat turn. Every tool calls
 * the same service method the matching screen calls, with the owner's own
 * context, so authorization, limits and audit logging cannot be bypassed.
 */
export function buildAssistantTools(
  ctx: AuthorizationContext,
  agent: AgentService,
  runner: AgentRunner,
): ToolSpec[] {
  const settingsPatch = updateAgentSettingsInputSchema.omit({ profile: true });
  return [
    {
      name: 'get_profile',
      description: "Read the owner's standing answers (work permit, languages, salary, ...).",
      shape: {},
      run: () => ({ profile: agent.getSettings(ctx).profile }),
    },
    {
      name: 'update_profile',
      description:
        'Replace the owner\'s profile with the full new text, one "label = value" per line. Read it first with get_profile and keep every existing fact you are not changing. Only write facts the owner stated.',
      shape: { profile: z.string().max(8000) },
      run: (args) => {
        const profile = typeof args['profile'] === 'string' ? args['profile'] : '';
        return { profile: agent.updateSettings(ctx, { profile }).profile };
      },
    },
    {
      name: 'list_tasks',
      description:
        'List browser-agent tasks (newest first) with their status, result and error. Optional status filter.',
      shape: {
        status: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']).optional(),
        limit: z.number().int().min(1).max(50).default(20),
      },
      run: (args) => {
        const limit = typeof args['limit'] === 'number' ? args['limit'] : 20;
        const status = args['status'];
        return agent
          .list(ctx)
          .filter((t) => status === undefined || t.status === status)
          .slice(0, limit)
          .map(brief);
      },
    },
    {
      name: 'add_task',
      description:
        'Queue a browser task. kind is linkedin_apply {jobUrl, title?, company?, answers?}, linkedin_search {keywords, location, easyApplyOnly}, gmail_read {query, maxResults} or gmail_send {to, subject, body}. Submissions (apply, send) obey the daily cap and pacing. Only queue a submission when the owner asked for it.',
      shape: {
        kind: z.enum(['linkedin_apply', 'linkedin_search', 'gmail_read', 'gmail_send']),
        payload: z.record(z.string(), z.unknown()),
      },
      run: (args) => {
        const parsed = createAgentTaskInputSchema.safeParse({
          kind: args['kind'],
          payload: args['payload'],
        });
        if (!parsed.success) {
          throw new Error(`invalid task: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
        }
        return brief(agent.create(ctx, parsed.data));
      },
    },
    {
      name: 'cancel_task',
      description: 'Cancel a queued task by id. Running or finished tasks cannot be cancelled.',
      shape: { id: z.string() },
      run: (args) => brief(agent.cancel(ctx, String(args['id']))),
    },
    {
      name: 'runner_status',
      description: 'Whether the browser agent is idle, running or stopping, and its current task.',
      shape: {},
      run: () => runner.status(ctx),
    },
    {
      name: 'start_runner',
      description:
        'Start the browser agent on the queue. It works through allowed tasks under the limits.',
      shape: {},
      run: () => runner.start(ctx),
    },
    {
      name: 'stop_runner',
      description: 'Stop the browser agent now. The task it is working on is marked failed.',
      shape: {},
      run: () => runner.stop(ctx),
    },
    {
      name: 'get_settings',
      description: 'Read the autopilot switch and limits (daily cap, pacing, break rules).',
      shape: {},
      run: () => {
        return withoutProfile(agent.getSettings(ctx));
      },
    },
    {
      name: 'update_settings',
      description:
        'Change the autopilot switch (paused) or limits. Only change what the owner asked for.',
      shape: settingsPatch.shape,
      run: (args) => {
        const parsed = settingsPatch.safeParse(args);
        if (!parsed.success) {
          throw new Error(
            `invalid settings: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
          );
        }
        return withoutProfile(agent.updateSettings(ctx, parsed.data));
      },
    },
    {
      name: 'recent_events',
      description:
        'Read the latest entries of the agent log (steps, errors, chat). Use it to explain what happened or why a task failed.',
      shape: {
        limit: z.number().int().min(1).max(100).default(30),
        errorsOnly: z.boolean().default(false),
      },
      run: (args) => {
        const limit = typeof args['limit'] === 'number' ? args['limit'] : 30;
        const events = agent.listEvents(ctx, {
          afterId: Math.max(0, agent.latestEventId() - 400),
          limit: 400,
        });
        return events
          .filter((e) => args['errorsOnly'] !== true || e.type === 'error')
          .slice(-limit)
          .map((e) => ({ id: e.id, at: e.at, type: e.type, taskId: e.taskId, text: e.text }));
      },
    },
    {
      name: 'tell_browser_agent',
      description:
        'Send an instruction to the browser agent while it is working on a task (it receives it right away). Does nothing if no task is running.',
      shape: { message: z.string().min(1).max(2000) },
      run: (args) => {
        const message = String(args['message']);
        const event = agent.recordEvent('owner', `To the browser agent: ${message}`, {
          data: { relay: true, text: message },
        });
        return { sent: true, eventId: event.id };
      },
    },
  ];
}
