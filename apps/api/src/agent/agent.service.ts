import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
  AgentClaimBlock,
  AgentClaimResult,
  AgentEvent,
  AgentEventType,
  AgentSettings,
  AgentTask,
  CreateAgentTaskInput,
  UpdateAgentSettingsInput,
} from '@alter-ego/shared';
import { SUBMISSION_KINDS } from '@alter-ego/shared';
import { AgentEventRepository, AgentTaskRepository, AuditRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException, notFound } from '../errors';
import type { ProfileExtractor } from './profile-extractor';
import { PROFILE_EXTRACTOR } from './profile-extractor';

function conflict(message: string): AppException {
  return new AppException('CONFLICT', message, 409);
}

/** Injectable clock so limit logic is testable without real waiting. */
export const AGENT_CLOCK = 'AGENT_CLOCK';
export type Clock = () => Date;

const DAY_MS = 24 * 60 * 60 * 1000;

function blocked(reason: AgentClaimBlock, retryAfterSeconds: number | null): AgentClaimResult {
  return { task: null, blocked: reason, retryAfterSeconds };
}

/**
 * Control plane for the browser agent. The owner queues tasks and sets
 * limits; the agent claims one task at a time, performs it in the owner's
 * logged-in browser, and reports back. Limits apply to *submissions*
 * (LinkedIn applications and sent emails): a daily cap, a minimum pause
 * between submissions, and a break after a run of them. Any site warning
 * reported by the agent pauses everything until the owner resumes.
 */
@Injectable()
export class AgentService {
  constructor(
    @Inject(AgentTaskRepository) private readonly tasks: AgentTaskRepository,
    @Inject(AgentEventRepository) private readonly events: AgentEventRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(AGENT_CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(PROFILE_EXTRACTOR)
    private readonly extractor: ProfileExtractor | null = null,
  ) {}

  /* ------------------------------ owner side ------------------------------ */

  create(ctx: AuthorizationContext, input: CreateAgentTaskInput): AgentTask {
    requireOwner(ctx);
    const task = this.tasks.create(input.kind, input.payload);
    this.record('owner', 'agent_task.queued', task, input.kind);
    return task;
  }

  list(ctx: AuthorizationContext): AgentTask[] {
    requireOwner(ctx);
    return this.tasks.list();
  }

  cancel(ctx: AuthorizationContext, id: string): AgentTask {
    requireOwner(ctx);
    const task = this.tasks.get(id);
    if (!task) {
      throw notFound('agent task', id);
    }
    if (!this.tasks.cancel(id)) {
      throw conflict(`task is ${task.status}; only queued tasks can be cancelled`);
    }
    this.record('owner', 'agent_task.cancelled', task, null);
    return this.tasks.get(id) as AgentTask;
  }

  getSettings(ctx: AuthorizationContext): AgentSettings {
    requireOwner(ctx);
    return this.tasks.getSettings();
  }

  updateSettings(ctx: AuthorizationContext, input: UpdateAgentSettingsInput): AgentSettings {
    requireOwner(ctx);
    const settings = this.tasks.updateSettings(input);
    this.audit.record({
      actor: 'owner',
      action: 'agent_settings.updated',
      decision: 'allow',
      targetType: 'agent_settings',
      targetId: null,
      reason: JSON.stringify(input),
    });
    return settings;
  }

  /* ------------------------------ agent side ------------------------------ */

  /**
   * Hands the agent the oldest queued task it may run right now. Reads
   * (search/read mail) are never rate limited here; submissions are.
   */
  claim(): AgentClaimResult {
    const settings = this.tasks.getSettings();
    if (settings.paused) {
      return blocked('paused', null);
    }
    if (this.tasks.hasRunning()) {
      return blocked('busy', null);
    }
    const queued = this.tasks.queued();
    if (queued.length === 0) {
      return blocked('empty', null);
    }

    let firstBlock: AgentClaimResult | null = null;
    for (const task of queued) {
      const gate = SUBMISSION_KINDS.includes(task.kind) ? this.submissionGate(settings) : null;
      if (gate) {
        firstBlock ??= gate;
        continue;
      }
      if (!this.tasks.markRunning(task.id)) {
        return blocked('busy', null);
      }
      const running = this.tasks.get(task.id) as AgentTask;
      this.record('agent', 'agent_task.started', running, null);
      return { task: running, blocked: null, retryAfterSeconds: null };
    }
    return firstBlock ?? blocked('empty', null);
  }

  complete(id: string, result: Record<string, unknown>): AgentTask {
    const task = this.requireRunning(id);
    this.tasks.finish(id, 'succeeded', result, null);
    this.record('agent', 'agent_task.succeeded', task, null);
    return this.tasks.get(id) as AgentTask;
  }

  /** `warning` = site warning/CAPTCHA/restriction: pause everything. */
  fail(id: string, error: string, warning: boolean): AgentTask {
    const task = this.requireRunning(id);
    this.tasks.finish(id, 'failed', null, error);
    this.record('agent', 'agent_task.failed', task, error);
    if (warning) {
      this.tasks.pause(`site warning during ${task.kind}: ${error}`.slice(0, 500));
      this.record('agent', 'agent.paused_on_warning', task, error);
    }
    return this.tasks.get(id) as AgentTask;
  }

  /* ------------------------------ event log ------------------------------ */

  /**
   * Records one agent event (internal; no owner check — the runner calls it).
   * The timestamp comes from the injected clock so ordering is testable.
   */
  recordEvent(
    type: AgentEventType,
    text: string,
    options: { taskId?: string | null; data?: Record<string, unknown> | null } = {},
  ): AgentEvent {
    return this.events.append({
      taskId: options.taskId ?? null,
      type,
      text,
      data: options.data ?? null,
      at: this.clock().toISOString(),
    });
  }

  listEvents(
    ctx: AuthorizationContext,
    options: { afterId?: number; taskId?: string; limit?: number } = {},
  ): AgentEvent[] {
    requireOwner(ctx);
    return this.events.list(options);
  }

  chat(ctx: AuthorizationContext, message: string, via: 'typed' | 'voice' = 'typed'): AgentEvent {
    requireOwner(ctx);
    const event = this.recordEvent('owner', message, via === 'voice' ? { data: { via } } : {});
    this.audit.record({
      actor: 'owner',
      action: 'agent.chat',
      decision: 'allow',
      targetType: 'agent_event',
      targetId: String(event.id),
      reason: via === 'voice' ? `[voice] ${message}` : message,
    });
    return event;
  }

  /**
   * Reads pasted text (resume, notes, an email) and merges the facts into the
   * owner's profile. The pasted text is never stored or written to the audit log.
   */
  async importProfile(ctx: AuthorizationContext, pasted: string): Promise<AgentSettings> {
    requireOwner(ctx);
    if (!this.extractor) {
      throw conflict('profile import is not available: no model connection is configured');
    }
    const current = this.tasks.getSettings().profile;
    let merged: string;
    try {
      merged = (await this.extractor({ current, pasted })).trim();
    } catch (error) {
      throw conflict(
        `could not read the text: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (merged.length === 0) {
      throw conflict('the model found no facts in that text; your profile was not changed');
    }
    if (merged.length > 8000) {
      throw conflict('the resulting profile is too long; paste a shorter text');
    }
    const settings = this.tasks.updateSettings({ profile: merged });
    this.audit.record({
      actor: 'owner',
      action: 'agent_profile.imported',
      decision: 'allow',
      targetType: 'agent_settings',
      targetId: null,
      reason: `pasted ${pasted.length} characters; profile is now ${merged.length} characters`,
    });
    return settings;
  }

  /** Internal: events after an id, for the runner (no owner check). */
  eventsAfter(afterId: number, limit = 200): AgentEvent[] {
    return this.events.list({ afterId, limit });
  }

  /** Internal: records that the chat agent is about to run a tool that changes data. */
  auditAssistantTool(name: string, args: unknown): void {
    this.audit.record({
      actor: 'assistant',
      action: `assistant.tool.${name}`,
      decision: 'allow',
      targetType: 'assistant_tool',
      targetId: null,
      reason: JSON.stringify(args).slice(0, 500),
    });
  }

  /** Internal: the owner's standing form answers, for the runner. */
  profile(): string {
    return this.tasks.getSettings().profile;
  }

  /** Internal: highest event id so far. */
  latestEventId(): number {
    return this.events.latestId();
  }

  /**
   * Fails every task left `running` by a previous process, so a crash or
   * restart can never block the queue forever. Returns how many were fixed.
   */
  recoverInterrupted(): number {
    let fixed = 0;
    for (const task of this.tasks.list()) {
      if (task.status === 'running') {
        this.fail(task.id, 'interrupted: the app restarted while this task was running', false);
        this.recordEvent(
          'error',
          `Task ${task.id} was interrupted by a restart and marked failed.`,
          {
            taskId: task.id,
          },
        );
        fixed += 1;
      }
    }
    return fixed;
  }

  /* -------------------------------- limits -------------------------------- */

  /** Returns a block when a submission may not start now; null when allowed. */
  private submissionGate(settings: AgentSettings): AgentClaimResult | null {
    const now = this.clock();
    const nowMs = now.getTime();

    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const today = this.tasks.submissionTimesSince(dayStart.toISOString());
    if (today.length >= settings.dailyCap) {
      return blocked('daily_cap', Math.ceil((dayStart.getTime() + DAY_MS - nowMs) / 1000));
    }

    // Newest first, looking back far enough to see a full break window.
    const recent = this.tasks.submissionTimesSince(new Date(nowMs - DAY_MS).toISOString());
    const last = recent[0];
    if (last === undefined) {
      return null;
    }
    const lastMs = new Date(last).getTime();

    const sincePause = (nowMs - lastMs) / 1000;
    if (sincePause < settings.pacingSeconds) {
      return blocked('pacing', Math.ceil(settings.pacingSeconds - sincePause));
    }

    // A "batch" is a run of submissions with gaps shorter than the break length.
    const gapLimitMs = settings.breakMinutes * 60 * 1000;
    let batch = 1;
    for (let i = 1; i < recent.length; i++) {
      const newer = new Date(recent[i - 1] as string).getTime();
      const older = new Date(recent[i] as string).getTime();
      if (newer - older >= gapLimitMs) {
        break;
      }
      batch++;
    }
    const sinceBreakMs = nowMs - lastMs;
    if (batch >= settings.breakAfter && sinceBreakMs < gapLimitMs) {
      return blocked('break', Math.ceil((gapLimitMs - sinceBreakMs) / 1000));
    }
    return null;
  }

  private requireRunning(id: string): AgentTask {
    const task = this.tasks.get(id);
    if (!task) {
      throw notFound('agent task', id);
    }
    if (task.status !== 'running') {
      throw conflict(`task is ${task.status}, not running`);
    }
    return task;
  }

  private record(actor: string, action: string, task: AgentTask, reason: string | null): void {
    this.audit.record({
      actor,
      action,
      decision: 'allow',
      targetType: 'agent_task',
      targetId: task.id,
      reason: reason ?? task.kind,
    });
  }
}
