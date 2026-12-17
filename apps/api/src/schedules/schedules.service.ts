import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import type {
  AgentTask,
  ChangeScheduleInput,
  CreateScheduleInput,
  ScheduleView,
  ScheduleWhen,
} from '@alter-ego/shared';
import { MAX_SCHEDULES } from '@alter-ego/shared';
import { AuditRepository, ScheduleRepository } from '@alter-ego/storage';
import type { StoredSchedule } from '@alter-ego/storage';
import { AgentRunner } from '../agent/agent.runner';
import { AGENT_CLOCK, AgentService } from '../agent/agent.service';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner, standingOrderContext } from '../authorization/authorization-context';
import { AppException, conflict, notFound, validation } from '../errors';
import { ExpertsService } from '../experts/experts.service';
import { nextTime, tooLate, whenInWords } from './schedule-time';

const TICK_MS = 20_000;
/** Pause between two tries to start waiting work, for example while a break is running. */
const RETRY_MS = 5 * 60_000;
const OVER = 'that time is already over';

/**
 * What experts do by themselves at set times. At each time the task goes into
 * the same queue, under the same limits, as if the owner had pressed the button;
 * a schedule never gives an expert more than the owner allows it.
 */
@Injectable()
export class SchedulesService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;
  /** Queued by a schedule and not begun yet. */
  private readonly waiting = new Set<string>();
  private stopsSeen = 0;
  private retryAfter = 0;

  constructor(
    @Inject(ScheduleRepository) private readonly schedules: ScheduleRepository,
    @Inject(ExpertsService)
    private readonly experts: Pick<
      ExpertsService,
      'canStart' | 'check' | 'list' | 'page' | 'start'
    >,
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(AgentRunner)
    private readonly runner: Pick<AgentRunner, 'startOnly' | 'status' | 'stops'>,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(AGENT_CLOCK) private readonly clock: () => Date,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /* ------------------------------ owner side ------------------------------ */

  list(ctx: AuthorizationContext): ScheduleView[] {
    requireOwner(ctx);
    return this.schedules.list().map((s) => this.view(ctx, s));
  }

  create(ctx: AuthorizationContext, order: CreateScheduleInput): ScheduleView {
    requireOwner(ctx);
    if (!this.experts.canStart(ctx, order.expert, order.task, 'schedule')) {
      throw validation('this task cannot be repeated; start it by hand');
    }
    if (this.schedules.list().length >= MAX_SCHEDULES) {
      throw conflict(`there are already ${MAX_SCHEDULES} schedules; delete one first`);
    }
    this.checkInput(ctx, order.expert, order.task, order.input);
    const now = this.clock();
    const saved = this.schedules.create(
      { ...order, nextAt: this.firstTime(order.when, now) },
      now.toISOString(),
    );
    this.record('owner', 'schedule.created', saved, whenInWords(saved.when));
    return this.view(ctx, saved);
  }

  change(ctx: AuthorizationContext, id: string, change: ChangeScheduleInput): ScheduleView {
    requireOwner(ctx);
    const old = this.require(id);
    const input = change.input ?? old.input;
    const when = change.when ?? old.when;
    // A finished "once" that gets a new time is meant to happen.
    const on = change.on ?? (change.when !== undefined && old.nextAt === null ? true : old.on);
    if (change.input !== undefined) {
      this.checkInput(ctx, old.expert, old.task, input);
    }
    const now = this.clock();
    const same = change.when === undefined && on === old.on;
    const nextAt = !on ? null : same ? old.nextAt : this.firstTime(when, now);
    const countedFrom = same ? old.countedFrom : now.toISOString();
    this.schedules.change(id, { input, when, on, nextAt, countedFrom }, now.toISOString());
    const saved = this.require(id);
    this.record('owner', 'schedule.changed', saved, on ? whenInWords(when) : 'switched off');
    return this.view(ctx, saved);
  }

  remove(ctx: AuthorizationContext, id: string): ScheduleView[] {
    requireOwner(ctx);
    const old = this.require(id);
    this.schedules.remove(id);
    this.record('owner', 'schedule.removed', old, whenInWords(old.when));
    return this.list(ctx);
  }

  /* ------------------------------- the clock ------------------------------- */

  /** Looks at the clock once. Nothing here may end the app. */
  tick(): void {
    this.guarded(() => {
      this.tellResults();
      // While autopilot is off nothing is due; it happens once when the owner turns it on again.
      if (this.agent.getSettings(standingOrderContext('clock')).paused) {
        return;
      }
      for (const schedule of this.schedules.due(this.clock().toISOString())) {
        this.guarded(() => this.run(schedule));
      }
      this.startWork();
    });
  }

  private guarded(work: () => void): void {
    try {
      work();
    } catch (error) {
      this.agent.recordEvent('error', `Schedule: ${describe(error)}`);
    }
  }

  private run(schedule: StoredSchedule): void {
    const ctx = standingOrderContext(schedule.id);
    const now = this.clock();
    const next = nextTime(schedule.when, now, new Date(schedule.countedFrom));
    this.schedules.advance(schedule.id, next?.toISOString() ?? null, now.toISOString());
    const skip = (note: string): void => {
      this.schedules.noteSkipped(schedule.id, note);
      this.record('schedule', 'schedule.skipped', schedule, note);
    };

    if (tooLate(new Date(schedule.nextAt ?? now), next, now)) {
      return skip('The computer was off at that time, and the next time is close.');
    }
    const last = schedule.lastTaskId ? this.agent.find(ctx, schedule.lastTaskId) : null;
    if (last?.status === 'running') {
      return skip('The last one was still running.');
    }
    if (last?.status === 'queued') {
      this.waiting.add(last.id);
      this.retryAfter = 0;
      return skip(`The last one still waits. ${last.held?.sentence ?? ''}`.trim());
    }
    try {
      if (!this.experts.canStart(ctx, schedule.expert, schedule.task, 'schedule')) {
        return skip('This task can no longer be repeated.');
      }
      const task = this.experts.start(ctx, schedule.expert, schedule.task, schedule.input);
      this.schedules.noteStarted(schedule.id, task.id);
      this.waiting.add(task.id);
      this.retryAfter = 0;
      this.record('schedule', 'schedule.started', schedule, task.id);
      this.agent.recordEvent('status', `Planned for now: ${whenInWords(schedule.when)}.`, {
        taskId: task.id,
      });
    } catch (error) {
      skip(error instanceof AppException ? sentence(describe(error)) : 'It could not be started.');
    }
  }

  /**
   * Gets the runner going for what the clock queued and for nothing else, unless
   * the owner pressed Stop since.
   */
  private startWork(): void {
    const ctx = standingOrderContext('clock');
    if (this.runner.stops !== this.stopsSeen) {
      this.stopsSeen = this.runner.stops;
      this.waiting.clear();
    }
    const ready: string[] = [];
    for (const id of this.waiting) {
      const task = this.agent.find(ctx, id);
      // With the count of today used up it waits for its next time, not for midnight.
      if (task?.status !== 'queued' || (task.held && task.held.kind !== 'ask')) {
        this.waiting.delete(id);
      } else if (!task.held) {
        ready.push(id);
      }
    }
    const now = this.clock().getTime();
    if (ready.length === 0) {
      return;
    }
    if (this.runner.status(ctx).state !== 'idle') {
      this.runner.startOnly(ctx, ready);
    } else if (now >= this.retryAfter) {
      this.retryAfter = now + RETRY_MS;
      this.runner.startOnly(ctx, ready);
    }
  }

  /** Nobody watched it, so the clone says in the chat how it went. */
  private tellResults(): void {
    for (const schedule of this.schedules.untold()) {
      const ctx = standingOrderContext(schedule.id);
      const task = schedule.lastTaskId ? this.agent.find(ctx, schedule.lastTaskId) : null;
      if (task && (task.status === 'queued' || task.status === 'running')) continue;
      this.schedules.markTold(schedule.id);
      if (!task || task.status === 'cancelled') continue;
      const title = this.titles(ctx, schedule).taskTitle;
      this.agent.recordEvent('assistant', `**${title}**, as planned. ${outcome(task)}`, {
        // The words come from a website or an email, so the chat agent gets the id, not the text.
        data: { source: 'schedule', taskId: task.id },
      });
    }
  }

  /* ------------------------------- internals ------------------------------- */

  private require(id: string): StoredSchedule {
    const found = this.schedules.get(id);
    if (!found) throw notFound('schedule', id);
    return found;
  }

  private firstTime(when: ScheduleWhen, now: Date): string {
    const next = nextTime(when, now, now);
    if (!next) throw validation(OVER);
    return next.toISOString();
  }

  /** A form that is wrong now would fail every time; a limit that is used up today would not. */
  private checkInput(
    ctx: AuthorizationContext,
    expert: string,
    task: string,
    input: Record<string, unknown>,
  ): void {
    const answer = this.experts.check(ctx, expert, task, input);
    if (answer.decision === 'invalid') {
      const [first] = Object.entries(answer.errors);
      throw validation(first ? `${first[0]}: ${first[1]}` : answer.sentence);
    }
  }

  private titles(
    ctx: AuthorizationContext,
    schedule: StoredSchedule,
  ): Pick<ScheduleView, 'expertName' | 'taskTitle' | 'form' | 'blocked'> {
    const expert = this.experts.list(ctx).find((e) => e.id === schedule.expert);
    const task = expert
      ? this.experts.page(ctx, expert.id).tasks.find((t) => t.id === schedule.task)
      : undefined;
    const paused = this.agent.getSettings(ctx).paused;
    return {
      expertName: expert?.name ?? schedule.expert,
      taskTitle: task?.title ?? schedule.task,
      form: task?.input ?? null,
      blocked: !expert
        ? 'This expert is not installed any more.'
        : !task?.repeats
          ? 'This task can no longer be repeated.'
          : !expert.on
            ? `${expert.name} is switched off.`
            : paused
              ? 'Autopilot is off. It starts when you turn it on.'
              : null,
    };
  }

  private view(ctx: AuthorizationContext, schedule: StoredSchedule): ScheduleView {
    const { id, expert, task, input, when, on, nextAt, lastAt, lastNote, lastTaskId } = schedule;
    const last = lastTaskId ? this.agent.find(ctx, lastTaskId) : null;
    return {
      ...{ id, expert, task, input, when, on, nextAt, lastAt, lastNote },
      ...this.titles(ctx, schedule),
      sentence: whenInWords(schedule.when),
      lastTask: last ? { id: last.id, status: last.status } : null,
    };
  }

  private record(actor: string, action: string, schedule: StoredSchedule, reason: string): void {
    this.audit.record({
      actor,
      action,
      decision: 'allow',
      targetType: 'schedule',
      targetId: schedule.id,
      reason: `${schedule.expert}.${schedule.task}: ${reason}`.slice(0, 500),
    });
  }
}

function outcome(task: AgentTask): string {
  if (task.status === 'failed') {
    return `It did not work: ${sentence(task.error ?? 'no reason given')}`;
  }
  const summary = task.result?.['summary'];
  return typeof summary === 'string' && summary !== '' ? summary : 'Done.';
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sentence(text: string): string {
  const upper = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(upper) ? upper : `${upper}.`;
}
