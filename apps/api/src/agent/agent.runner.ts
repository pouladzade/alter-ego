import type {
  BeforeApplicationShutdown,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { AgentTask } from '@alter-ego/shared';
import { AppMetaRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException } from '../errors';
import { ExpertBriefs } from '../experts/expert-briefs';
import { NewsService } from '../news/news.service';
import {
  DECLINED_MESSAGE,
  QUESTION_WAIT_MS,
  answerMessage,
  buildTaskPrompt,
  noAnswerMessage,
} from './agent-prompt';
import type { AgentSession, SessionEvent, SessionFactory } from './agent-session';
import { SESSION_FACTORY } from './agent-session';
import { LOCKED_REASON, SecretMasker, fillProblem, loginsFor } from './browser-gate/secret-fill';
import type { RecordFill, SessionLogin } from './browser-gate/secret-fill';
import { SecretsService } from '../secrets/secrets.service';
import { AgentService } from './agent.service';

/** Opens the owner's signed-in browser before a session starts. */
export const BROWSER_PREPARE = Symbol('AGENT_BROWSER_PREPARE');

export type RunnerState = 'idle' | 'running' | 'stopping';

export interface RunnerStatus {
  state: RunnerState;
  taskId: string | null;
  /** Set while it does only what a schedule planned; everything else in the queue keeps waiting. */
  onlyPlanned?: true;
  /** Set while it rests between two tasks; it goes on by itself at `until`. */
  resting?: Rest;
}

/** The pause after one, the break after many, or a subscription that is used up for now. */
export interface Rest {
  why: 'pause' | 'break' | 'subscription';
  until: string;
}

const CHAT_POLL_MS = 500;
const WAIT_STEP_MS = 1000;
/** While it rests it looks this often whether something else may start. */
const LOOK_AGAIN_SECONDS = 15;
/** A rest whose end moves by less than this is still the same one. */
const SAME_REST_MS = 5000;
/** How long to wait when the subscription is used up and nobody says until when. */
const SUBSCRIPTION_WAIT_MS = 30 * 60_000;
const RESUME_TICK_MS = 30_000;
/** Closing the app waits this long at most for the task in hand. */
const CLOSE_MS = 5000;
/** What is left after today's count goes on at this hour, not at midnight. */
const MORNING_HOUR = 8;
/** `now`, or the time from which the rest of the queue goes on by itself. */
const GOES_ON_KEY = 'runner_goes_on';
const STARTED_AGAIN_KEY = 'runner_started_again';
const MAX_REMINDERS = 2;
const REMINDER =
  'You stopped without a result. Go on with the same task from where you are: take a new snapshot and do the next step. If something was pressed already, look whether it worked before you press it again. When the task is done or cannot be done, call the report tool.';
const USED_UP = /(hit|reached) your .*limit|usage limit/i;

/** The first morning after the count of today starts again (00:00 UTC). */
export function nextMorning(now: Date): Date {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const morning = new Date(reset);
  morning.setHours(MORNING_HOUR, 0, 0, 0);
  if (morning < reset) morning.setDate(morning.getDate() + 1);
  return morning;
}

function clockTime(at: Date): string {
  return at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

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
export class AgentRunner
  implements OnModuleInit, OnApplicationBootstrap, BeforeApplicationShutdown
{
  private state: RunnerState = 'idle';
  private current: { task: AgentTask; session: AgentSession } | null = null;
  private stopRequested = false;
  /** A task is in hand, also while its browser is still opening. */
  private inTask = false;
  /** The only tasks this run may take; null for the whole queue. */
  private only: Set<string> | null = null;
  /** Goes up each time work is stopped, so nothing that was waiting starts by itself afterwards. */
  private stopCount = 0;
  private rest: Rest | null = null;
  /** Nothing starts before this, because the subscription is used up (ms). */
  private usedUpUntil = 0;
  private closing = false;
  private done: Promise<void> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(ExpertBriefs) private readonly briefs: Pick<ExpertBriefs, 'brief' | 'files'>,
    @Inject(SESSION_FACTORY) private readonly factory: SessionFactory,
    @Inject(AppMetaRepository) private readonly memory: Pick<AppMetaRepository, 'get' | 'set'>,
    @Optional()
    @Inject(NewsService)
    private readonly news: Pick<NewsService, 'recordFinish'> | null = null,
    @Optional()
    @Inject(BROWSER_PREPARE)
    private readonly prepare: (() => Promise<void>) | null = null,
    @Optional()
    @Inject(SecretsService)
    private readonly secrets: Pick<
      SecretsService,
      'logins' | 'isOpen' | 'valueForFill' | 'recordFill' | 'lockForAlarm'
    > | null = null,
  ) {}

  /**
   * The saved logins of this task's websites, each part with its value or why it
   * cannot be filled. The values go to the session's secrets file and the masker only.
   */
  private loginsFor(hosts: readonly string[]): SessionLogin[] {
    const vault = this.secrets;
    if (!vault) {
      return [];
    }
    const open = vault.isOpen();
    return loginsFor(vault.logins(), hosts).flatMap((login) =>
      (['username', 'secret'] as const).map((part): SessionLogin => {
        const value = open ? vault.valueForFill(login.name, part) : null;
        const problem = !open
          ? LOCKED_REASON
          : value === null
            ? part === 'username'
              ? `${login.name} has no saved user name.`
              : `${login.name} could not be opened.`
            : fillProblem(part, value);
        return { ...login, part, value: problem === null ? value : null, problem };
      }),
    );
  }

  /** One audit row and one line in the timeline per fill; never a value. */
  private fillRecorder(taskId: string): RecordFill | null {
    const vault = this.secrets;
    if (!vault) {
      return null;
    }
    return ({ name, host, allowed, reason }) => {
      vault.recordFill({ name, host, taskId, allowed, reason });
      this.agent.recordEvent(
        'status',
        allowed
          ? `Filled the saved login ${name} on ${host}.`
          : `Did not fill the saved login ${name}: ${reason}`,
        { taskId },
      );
    };
  }

  onModuleInit(): void {
    const [again] = this.agent.recoverInterrupted(this.memory.get(STARTED_AGAIN_KEY));
    if (again !== undefined) this.memory.set(STARTED_AGAIN_KEY, again);
  }

  onApplicationBootstrap(): void {
    this.resume();
    this.timer = setInterval(() => this.resume(), RESUME_TICK_MS);
    this.timer.unref();
  }

  /** Goes on with a queue that a restart or the count of the day has cut off. */
  resume(): void {
    const from = this.memory.get(GOES_ON_KEY);
    if (!from || this.closing || this.state !== 'idle') return;
    if (from !== 'now' && Date.parse(from) > Date.now()) return;
    this.begin(
      null,
      from === 'now' ? 'The app was restarted. The work goes on.' : 'A new day. The work goes on.',
    );
  }

  /**
   * Closing the app ends the agent's session first, so it never works on alone.
   * This is not Stop: the work goes on after the next start.
   */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.closing = true;
    if (this.state === 'idle') return;
    this.stopRequested = true;
    this.state = 'stopping';
    this.agent.recordEvent('status', 'The app is closing.');
    await this.current?.session.stop();
    const tooLong = new Promise<void>((resolve) => {
      setTimeout(resolve, CLOSE_MS).unref();
    });
    await Promise.race([this.done, tooLong]);
  }

  status(ctx: AuthorizationContext): RunnerStatus {
    requireOwner(ctx);
    return {
      state: this.state,
      taskId: this.current?.task.id ?? null,
      ...(this.only ? { onlyPlanned: true as const } : {}),
      ...(this.rest ? { resting: this.rest } : {}),
    };
  }

  /** Nothing is half done now: it is idle, or it rests between two tasks. */
  get betweenTasks(): boolean {
    return !this.inTask;
  }

  get stops(): number {
    return this.stopCount;
  }

  /** Starts working through the queue. Returns immediately; the loop runs on. */
  start(ctx: AuthorizationContext): RunnerStatus {
    requireOwner(ctx);
    if (this.state === 'running' && this.only) {
      this.only = null;
      this.memory.set(GOES_ON_KEY, 'now');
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
    if (only === null) this.memory.set(GOES_ON_KEY, 'now');
    this.agent.recordEvent('status', note);
    this.done = this.loop();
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
    // Also ends what would have gone on tomorrow.
    this.memory.set(GOES_ON_KEY, '');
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
    let tomorrow = false;
    try {
      while (!this.stopRequested) {
        if (this.usedUpUntil > Date.now()) {
          await this.restFor('subscription', (this.usedUpUntil - Date.now()) / 1000);
          continue;
        }
        const claim = this.agent.claim(this.only);
        if (claim.task) {
          this.rest = null;
          this.inTask = true;
          try {
            await this.runTask(claim.task);
          } finally {
            this.inTask = false;
          }
          continue;
        }
        const reason = claim.blocked ?? 'empty';
        const wait = claim.retryAfterSeconds;
        if ((reason === 'pacing' || reason === 'break') && wait !== null) {
          await this.restFor(reason === 'break' ? 'break' : 'pause', wait);
          continue;
        }
        tomorrow = reason === 'daily_cap' && this.only === null;
        this.agent.recordEvent('status', this.blockedMessage(reason));
        break;
      }
    } catch (error) {
      this.agent.recordEvent('error', `Runner crashed: ${this.describe(error)}`);
    } finally {
      if (this.only === null && !this.closing) {
        this.memory.set(GOES_ON_KEY, tomorrow ? nextMorning(new Date()).toISOString() : '');
      }
      this.current = null;
      this.only = null;
      this.rest = null;
      this.state = 'idle';
      this.agent.recordEvent('status', 'Runner stopped.');
    }
  }

  /**
   * Rests and then goes on by itself. It looks again now and then, because
   * reading may start during a break and the owner may change a limit.
   */
  private async restFor(why: Rest['why'], seconds: number): Promise<void> {
    const until = new Date(Date.now() + seconds * 1000);
    const before = this.rest;
    if (
      before?.why !== why ||
      Math.abs(until.getTime() - Date.parse(before.until)) > SAME_REST_MS
    ) {
      this.rest = { why, until: until.toISOString() };
      const words = {
        pause: 'Pause before the next one',
        break: 'On a break after many in a row',
        subscription: 'The subscription is used up for now',
      }[why];
      this.agent.recordEvent('status', `${words}. Goes on by itself at ${clockTime(until)}.`);
    }
    await this.waitFor(Math.min(seconds, LOOK_AGAIN_SECONDS));
  }

  private blockedMessage(reason: string): string {
    switch (reason) {
      case 'empty':
        return this.only
          ? 'What was planned is done. Runner finished.'
          : 'Queue is empty. Runner finished.';
      case 'paused':
        return 'Autopilot is off. Turn it on to continue.';
      case 'daily_cap':
        return this.only
          ? "Today's count is used up."
          : `Today's count is used up. The rest goes on by itself tomorrow at ${MORNING_HOUR}:00.`;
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
    let reminders = 0;
    // Filled values of this task, hidden from the event log as from the model.
    const masker = new SecretMasker();
    let usedUp: number | null = null;
    let session: AgentSession;
    const box: { session: AgentSession | null } = { session: null };
    // The turn that asked ends without a result, and rightly so: the answer starts the next one.
    let askingTurn = false;
    let questionTimer: NodeJS.Timeout | null = null;
    const endWait = (): void => {
      if (questionTimer !== null) clearTimeout(questionTimer);
      questionTimer = null;
    };
    try {
      const files = await this.briefs.files(task);
      await this.prepare?.();
      const brief = this.briefs.brief(task);
      const logins = this.loginsFor(taskHosts(task, brief.sites));
      // Names and sites only, once per login.
      const named = [
        ...new Map(logins.map((l) => [l.name, { name: l.name, site: l.site }])).values(),
      ];
      session = this.factory({
        prompt: buildTaskPrompt(
          taskId,
          brief,
          this.agent.profile(),
          files,
          task.approvedAt,
          this.agent.identity(),
          named,
        ),
        files,
        logins,
        recordFill: this.fillRecorder(taskId),
        masker,
        vaultOpen: () => this.secrets?.isOpen() ?? false,
        onAlarm: () => {
          this.secrets?.lockForAlarm(taskId);
          this.agent.recordEvent(
            'error',
            'Text of this task matched a saved password. The vault is locked: look at this task before you open it again.',
            { taskId },
          );
        },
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
          givesFile: (file, site) => this.agent.givesFile(task, file, site),
        },
        onAsk: (raw) => {
          const question = masker.maskText(raw);
          if (reported || this.stopRequested) return 'This task is over. Do nothing more.';
          // No answer in time: the clone tells the truth by itself, and the task goes on.
          const waitUntil = (at: Date): void => {
            endWait();
            questionTimer = setTimeout(
              () => {
                questionTimer = null;
                if (this.agent.dropQuestion(taskId, 'No answer in time: it says it is an AI.')) {
                  box.session?.send(noAnswerMessage(question));
                }
              },
              Math.max(0, at.getTime() - Date.now()),
            );
            questionTimer.unref();
          };
          const until = new Date(Date.now() + QUESTION_WAIT_MS);
          const asked = this.agent.ask(
            taskId,
            question,
            until,
            (answer) => {
              endWait();
              box.session?.send(
                answer === null ? DECLINED_MESSAGE : answerMessage(question, answer),
              );
            },
            waitUntil,
          );
          if (asked === null) return 'A question already waits. Wait for its answer.';
          askingTurn = true;
          waitUntil(until);
          return 'Your Master is asked. Do nothing now; the answer comes as a message.';
        },
        onReport: (said) => {
          if (reported) {
            return;
          }
          const report = masker.mask(said);
          reported = true;
          if (report.ok) {
            const details =
              report.details && typeof report.details === 'object'
                ? (report.details as Record<string, unknown>)
                : {};
            this.agent.complete(taskId, { summary: report.summary, ...details });
            this.agent.recordEvent('status', `Task succeeded: ${report.summary}`, { taskId });
            const seen = box.session?.seenAddresses?.() ?? new Set<string>();
            const recorded = this.news?.recordFinish(taskId, seen);
            if (recorded && recorded.added === 0 && recorded.skipped > 0) {
              this.agent.recordEvent(
                'error',
                `A check reported results but none could be remembered (${recorded.added} added, ${recorded.skipped} skipped).`,
                { taskId },
              );
            }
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
    box.session = session;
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
        if (event.kind === 'limit') {
          usedUp = event.until ?? Date.now() + SUBSCRIPTION_WAIT_MS;
          continue;
        }
        if (event.kind === 'result' && !reported && !this.stopRequested) {
          if (event.ok && askingTurn) {
            askingTurn = false;
            this.record(masker.mask(event), taskId);
            continue;
          }
          if (event.ok && reminders < MAX_REMINDERS) {
            reminders += 1;
            this.agent.recordEvent('status', 'It stopped without a result and was told to go on.', {
              taskId,
            });
            session.send(REMINDER);
            continue;
          }
          if (!event.ok && USED_UP.test(event.text)) {
            usedUp ??= Date.now() + SUBSCRIPTION_WAIT_MS;
          }
        }
        this.record(masker.mask(event), taskId);
      }
    } catch (error) {
      this.agent.recordEvent('error', `Agent session error: ${this.describe(error)}`, { taskId });
    } finally {
      clearInterval(chat);
      endWait();
      this.agent.dropQuestion(taskId, null);
      this.current = null;
    }

    if (!reported) {
      this.endUnreported(taskId, usedUp);
    }
  }

  /** The session is over and nobody said how it went. */
  private endUnreported(taskId: string, usedUp: number | null): void {
    if (usedUp !== null) {
      this.usedUpUntil = usedUp;
      this.agent.recordEvent(
        'assistant',
        `The subscription is used up for now. I go on by myself at ${clockTime(new Date(usedUp))}.`,
      );
    }
    const cutOff = this.closing
      ? 'the app was closed.'
      : usedUp !== null
        ? 'the subscription is used up for now.'
        : null;
    if (cutOff !== null && this.agent.putBack(taskId, cutOff)) {
      return;
    }
    const reason = this.closing
      ? 'interrupted: the app was closed while this task was running'
      : this.stopRequested
        ? 'stopped by the owner'
        : usedUp !== null
          ? 'the subscription was used up in the middle of this task'
          : 'the agent ended without reporting a result';
    this.agent.fail(taskId, reason, false);
    this.agent.recordEvent('error', `Task failed: ${reason}.`, { taskId });
  }

  private record(event: Exclude<SessionEvent, { kind: 'limit' }>, taskId: string): void {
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

/** The hosts of a task: its websites and the host of every link it carries. */
export function taskHosts(task: AgentTask, sites: readonly string[]): string[] {
  const hosts = new Set(sites.map((site) => site.toLowerCase()));
  for (const value of Object.values(task.payload)) {
    if (typeof value !== 'string' || !/^https:\/\//i.test(value)) continue;
    try {
      hosts.add(new URL(value).hostname.toLowerCase());
    } catch {
      // Not a link.
    }
  }
  return [...hosts];
}
