import type { BeforeApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { AgentTask } from '@alter-ego/shared';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { ExpertBriefs } from '../experts/expert-briefs';
import { buildTaskPrompt } from './agent-prompt';
import type { AgentSession, SessionEvent, SessionFactory } from './agent-session';
import { SESSION_FACTORY } from './agent-session';
import { AgentService } from './agent.service';

/** Opens the owner's signed-in browser before a session starts. */
export const BROWSER_PREPARE = Symbol('AGENT_BROWSER_PREPARE');

export type RunnerState = 'idle' | 'running' | 'stopping';

export interface RunnerStatus {
  state: RunnerState;
  taskId: string | null;
  /** Set while it does only what a schedule planned; everything else in the queue keeps waiting. */
  onlyPlanned?: true;
}

const CHAT_POLL_MS = 500;
const WAIT_STEP_MS = 1000;
/** Longest the runner will wait for pacing before it hands control back. */
const MAX_WAIT_SECONDS = 15 * 60;

function conflict(message: string): AppException {
  return new AppException('CONFLICT', message, 409);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Drives the browser agent: claims queued tasks under the owner's limits, runs
 * one session per task, relays owner chat into it, and records every step.
 */
@Injectable()
export class AgentRunner implements OnModuleInit, BeforeApplicationShutdown {
  private state: RunnerState = 'idle';
  private current: { task: AgentTask; session: AgentSession } | null = null;
  private stopRequested = false;
  /** The only tasks this run may take; null for the whole queue. */
  private only: Set<string> | null = null;
  /** Goes up each time work is stopped, so nothing that was waiting starts by itself afterwards. */
  private stopCount = 0;

  constructor(
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(ExpertBriefs) private readonly briefs: Pick<ExpertBriefs, 'brief'>,
    @Inject(SESSION_FACTORY) private readonly factory: SessionFactory,
    @Optional()
    @Inject(BROWSER_PREPARE)
    private readonly prepare: (() => Promise<void>) | null = null,
  ) {}

  onModuleInit(): void {
    this.agent.recoverInterrupted();
  }

  /** Closing the app ends the agent's session first, so it never works on alone. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.stopNow();
  }

  status(ctx: AuthorizationContext): RunnerStatus {
    requireOwner(ctx);
    return {
      state: this.state,
      taskId: this.current?.task.id ?? null,
      ...(this.only ? { onlyPlanned: true as const } : {}),
    };
  }

  get stops(): number {
    return this.stopCount;
  }

  /** Starts working through the queue. Returns immediately; the loop runs on. */
  start(ctx: AuthorizationContext): RunnerStatus {
    requireOwner(ctx);
    if (this.state === 'running' && this.only) {
      this.only = null;
      this.agent.recordEvent('status', 'Runner goes on with the whole queue.');
      return this.status(ctx);
    }
    if (this.state !== 'idle') {
      throw conflict(`runner is already ${this.state}`);
    }
    return this.begin(null, 'Runner started.');
  }

  /**
   * Does these tasks and leaves the rest of the queue alone. A run of the whole
   * queue takes them anyway; a planned run that is under way takes them as well.
   */
  startOnly(ctx: AuthorizationContext, taskIds: readonly string[]): RunnerStatus {
    requireOwner(ctx);
    if (this.state === 'idle') {
      return this.begin(new Set(taskIds), 'Runner started for what is planned now.');
    }
    if (this.state === 'running') {
      taskIds.forEach((id) => this.only?.add(id));
    }
    return this.status(ctx);
  }

  private begin(only: Set<string> | null, note: string): RunnerStatus {
    this.only = only;
    this.state = 'running';
    this.stopRequested = false;
    this.agent.recordEvent('status', note);
    void this.loop();
    return { state: this.state, taskId: null, ...(only ? { onlyPlanned: true as const } : {}) };
  }

  /** Stops after interrupting the current task, which is marked failed. */
  async stop(ctx: AuthorizationContext): Promise<RunnerStatus> {
    requireOwner(ctx);
    return this.stopNow();
  }

  /**
   * Stops without asking who is calling, so it works after the session has
   * expired. It can only end work, never start or allow any.
   */
  async stopNow(): Promise<RunnerStatus> {
    if (this.state === 'idle') {
      return { state: 'idle', taskId: null };
    }
    this.stopRequested = true;
    this.stopCount += 1;
    this.state = 'stopping';
    this.agent.recordEvent('status', 'Stop requested by the owner.');
    await this.current?.session.stop();
    return { state: this.state, taskId: this.current?.task.id ?? null };
  }

  private async loop(): Promise<void> {
    try {
      while (!this.stopRequested) {
        const claim = this.agent.claim(this.only);
        if (claim.task) {
          await this.runTask(claim.task);
          continue;
        }
        const reason = claim.blocked ?? 'empty';
        const wait = claim.retryAfterSeconds;
        if (reason === 'pacing' && wait !== null && wait <= MAX_WAIT_SECONDS) {
          this.agent.recordEvent('status', `Waiting ${wait}s before the next submission (pacing).`);
          await this.waitFor(wait);
          continue;
        }
        this.agent.recordEvent('status', this.blockedMessage(reason, wait));
        break;
      }
    } catch (error) {
      this.agent.recordEvent('error', `Runner crashed: ${this.describe(error)}`);
    } finally {
      this.current = null;
      this.only = null;
      this.state = 'idle';
      this.agent.recordEvent('status', 'Runner stopped.');
    }
  }

  private blockedMessage(reason: string, wait: number | null): string {
    switch (reason) {
      case 'empty':
        return this.only
          ? 'What was planned is done. Runner finished.'
          : 'Queue is empty. Runner finished.';
      case 'paused':
        return 'Autopilot is off. Turn it on to continue.';
      case 'daily_cap':
        return 'Daily limit reached. Runner stopped until tomorrow (00:00 UTC).';
      case 'break':
        return `On a scheduled break${wait === null ? '' : ` (${Math.ceil(wait / 60)} min left)`}. Start the runner again afterwards.`;
      case 'pacing':
        return `The next one may start in ${Math.ceil((wait ?? 60) / 60)} min. Start the runner again then.`;
      case 'needs_owner':
        return 'The tasks left in the queue need your OK. Allow them, then start the runner again.';
      case 'blocked':
        return 'The tasks left in the queue are blocked by your limits, or their expert is switched off.';
      default:
        return `Runner stopped: ${reason}.`;
    }
  }

  private async waitFor(seconds: number): Promise<void> {
    for (let left = seconds * 1000; left > 0 && !this.stopRequested; left -= WAIT_STEP_MS) {
      await sleep(Math.min(WAIT_STEP_MS, left));
    }
  }

  private describe(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private async runTask(task: AgentTask): Promise<void> {
    const taskId = task.id;
    const name = task.about ? `"${task.about.title}"` : `${task.kind} task`;
    this.agent.recordEvent('status', `Started ${name}.`, { taskId });
    let reported = false;
    let session: AgentSession;
    try {
      await this.prepare?.();
      session = this.factory({
        prompt: buildTaskPrompt(taskId, this.briefs.brief(task), this.agent.profile()),
        guard: {
          task,
          halted: () => {
            if (this.stopRequested) {
              return 'The owner pressed Stop. Do nothing more.';
            }
            return reported ? 'This task is already reported as finished. Do nothing more.' : null;
          },
          plan: this.agent.plan(task),
          observed: (key) => this.agent.observed(taskId, key),
          permit: (seen) => {
            const permit = this.agent.permit(taskId, seen);
            this.agent.recordEvent(
              'status',
              permit.ok ? 'Allowed to send: inside your limits.' : `Not sent: ${permit.reason}`,
              { taskId },
            );
            return permit;
          },
          release: (note) => this.agent.release(taskId, note),
        },
        onReport: (report) => {
          if (reported) {
            return;
          }
          reported = true;
          if (report.ok) {
            const details =
              report.details && typeof report.details === 'object'
                ? (report.details as Record<string, unknown>)
                : {};
            this.agent.complete(taskId, { summary: report.summary, ...details });
            this.agent.recordEvent('status', `Task succeeded: ${report.summary}`, { taskId });
          } else {
            this.agent.fail(taskId, report.summary, report.warning);
            this.agent.recordEvent('error', `Task failed: ${report.summary}`, { taskId });
            if (report.warning) {
              this.agent.recordEvent('error', 'Site warning. Autopilot is now off.', { taskId });
            }
          }
        },
      });
    } catch (error) {
      this.agent.fail(taskId, `could not start the agent: ${this.describe(error)}`, false);
      this.agent.recordEvent('error', `Could not start the agent: ${this.describe(error)}`, {
        taskId,
      });
      return;
    }
    this.current = { task, session };
    if (this.stopRequested) {
      // Stop arrived while the browser was opening, before there was a session to interrupt.
      await session.stop();
    }

    let lastChatId = this.agent.latestEventId();
    const chat = setInterval(() => {
      for (const event of this.agent.eventsAfter(lastChatId)) {
        lastChatId = event.id;
        // Only instructions the central agent explicitly relays reach the browser agent.
        if (event.type === 'owner' && event.data?.['relay'] === true) {
          session.send(typeof event.data['text'] === 'string' ? event.data['text'] : event.text);
        }
      }
    }, CHAT_POLL_MS);

    try {
      for await (const event of session.events) {
        this.record(event, taskId);
      }
    } catch (error) {
      this.agent.recordEvent('error', `Agent session error: ${this.describe(error)}`, { taskId });
    } finally {
      clearInterval(chat);
      this.current = null;
    }

    if (!reported) {
      const reason = this.stopRequested
        ? 'stopped by the owner'
        : 'the agent ended without reporting a result';
      this.agent.fail(taskId, reason, false);
      this.agent.recordEvent('error', `Task failed: ${reason}.`, { taskId });
    }
  }

  private record(event: SessionEvent, taskId: string): void {
    switch (event.kind) {
      case 'init':
        this.agent.recordEvent(
          'status',
          `Agent session ready (${event.model}, ${event.tools} tools; ${event.mcp}).`,
          { taskId, data: { apiKeySource: event.apiKeySource } },
        );
        break;
      case 'assistant':
        this.agent.recordEvent('assistant', event.text, { taskId });
        break;
      case 'tool':
        this.agent.recordEvent('tool', event.name.replace(/^mcp__/, ''), {
          taskId,
          data: event.input,
        });
        break;
      case 'tool_result':
        this.agent.recordEvent(
          event.isError ? 'error' : 'tool_result',
          event.summary || '(empty)',
          {
            taskId,
          },
        );
        break;
      case 'result':
        this.agent.recordEvent(
          event.ok ? 'status' : 'error',
          event.ok ? 'Agent finished.' : `Agent stopped: ${event.text}`,
          { taskId, data: { costUsd: event.costUsd } },
        );
        break;
      case 'error':
        this.agent.recordEvent('error', event.message, { taskId });
        break;
    }
  }
}
