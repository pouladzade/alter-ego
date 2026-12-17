import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import type { AgentTask } from '@alter-ego/shared';
import {
  AgentTaskRepository,
  AppMetaRepository,
  FollowUpRepository,
  ScheduleRepository,
} from '@alter-ego/storage';
import type { FollowUp } from '@alter-ego/storage';
import { AgentRunner } from '../agent/agent.runner';
import { AGENT_CLOCK, AgentService } from '../agent/agent.service';
import { AssistantService } from '../agent/assistant.service';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner, standingOrderContext } from '../authorization/authorization-context';
import type { DesktopNote } from './desktop-note';
import type { Finished } from './report-text';
import { noteText, reportText, titleOf } from './report-text';

const TICK_MS = 4_000;
/** While work goes on, the owner hears about what is finished after this long at the latest. */
const LONGEST_SILENCE_MS = 10 * 60_000;
const DESKTOP_KEY = 'desktop_notes';
const STOPPED = /^stopped by the owner/;

/**
 * Tells the owner how work ended, in the conversation and on the desktop, and
 * lets the clone go on with what it said it would do afterwards. The report
 * itself is written by code, not by the model.
 */
@Injectable()
export class ReportsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;
  private stopsSeen = 0;
  private desktop: DesktopNote = () => undefined;
  /** Tasks that wait for an OK and that the owner has had a note about. */
  private asked: Set<string> | null = null;

  constructor(
    @Inject(AgentTaskRepository) private readonly tasks: AgentTaskRepository,
    @Inject(FollowUpRepository) private readonly followUps: FollowUpRepository,
    @Inject(ScheduleRepository) private readonly schedules: ScheduleRepository,
    @Inject(AppMetaRepository) private readonly meta: AppMetaRepository,
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(AgentRunner) private readonly runner: Pick<AgentRunner, 'status' | 'stops'>,
    @Inject(AssistantService)
    private readonly assistant: Pick<AssistantService, 'goOn' | 'busy'>,
    @Inject(AGENT_CLOCK) private readonly clock: () => Date,
  ) {}

  /** The real start of the app connects the desktop; tests and tools stay silent. */
  connectDesktop(note: DesktopNote): void {
    this.desktop = note;
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  desktopOn(ctx: AuthorizationContext): boolean {
    requireOwner(ctx);
    return this.meta.get(DESKTOP_KEY) !== 'off';
  }

  setDesktop(ctx: AuthorizationContext, on: boolean): boolean {
    requireOwner(ctx);
    this.meta.set(DESKTOP_KEY, on ? 'on' : 'off');
    return on;
  }

  /** Looks once. Nothing here may end the app. */
  tick(): void {
    try {
      this.dropAfterStop();
      this.goOn();
      this.report();
      this.noteQuestions();
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      this.agent.recordEvent('error', `Report: ${why}`);
    }
  }

  /** After Stop the clone does not go on by itself. */
  private dropAfterStop(): void {
    if (this.runner.stops === this.stopsSeen) return;
    this.stopsSeen = this.runner.stops;
    for (const { id } of this.followUps.waiting()) this.end(id, 'dropped');
  }

  private goOn(): void {
    const ctx = standingOrderContext('follow-up');
    if (this.assistant.busy || this.agent.getSettings(ctx).paused) return;
    const idle = this.runner.status(ctx).state === 'idle';
    for (const followUp of this.followUps.waiting()) {
      const tasks = this.find(ctx, followUp);
      const open = tasks.filter((t) => t.status === 'queued' || t.status === 'running');
      const ended = tasks.filter((t) => t.status === 'succeeded' || t.status === 'failed');
      if (open.length === 0 && ended.length === 0) {
        this.end(followUp.id, 'dropped');
        continue;
      }
      // What a limit holds back may take until tomorrow; the owner should hear about the rest now.
      const stuck = idle && ended.length > 0 && open.every((t) => t.held !== undefined);
      if (open.length > 0 && !stuck) continue;
      if (!this.end(followUp.id, 'done')) continue;
      this.tasks.markTold(ended.map((t) => t.id));
      this.assistant.goOn(ctx, {
        what: followUp.what,
        step: followUp.step,
        tasks: tasks.map((t) => ({
          id: t.id,
          title: titleOf(t),
          state: t.held && t.status === 'queued' ? `waits: ${t.held.sentence}` : t.status,
        })),
      });
      this.note('Your clone goes on with the next step.');
      return;
    }
  }

  private report(): void {
    // The clone finishes its sentence first.
    if (this.assistant.busy) return;
    const ctx = standingOrderContext('report');
    const spokenFor = new Set(this.followUps.waiting().flatMap((f) => f.taskIds));
    const untold = this.tasks.untold().filter((t) => !spokenFor.has(t.id));
    const [oldest] = untold;
    if (!oldest) return;
    const age = this.clock().getTime() - new Date(oldest.finishedAt ?? 0).getTime();
    const idle = this.runner.status(ctx).state === 'idle';
    if (!idle && age < LONGEST_SILENCE_MS) return;

    this.tasks.markTold(untold.map((t) => t.id));
    const finished: Finished[] = untold
      // The owner pressed Stop and knows.
      .filter((t) => !STOPPED.test(t.error ?? ''))
      .map((t) => ({
        task: this.agent.find(ctx, t.id) ?? t,
        planned: this.schedules.isPlanned(t.id),
      }));
    if (finished.length === 0) return;
    const held = idle ? this.agent.list(ctx).filter((t) => t.status === 'queued' && t.held) : [];
    this.agent.recordEvent('assistant', reportText(finished, held), {
      // The words come from a website or an email, so the chat agent gets the ids, not the text.
      data: { source: 'report', taskIds: finished.map(({ task }) => task.id) },
    });
    this.note(noteText(finished));
  }

  /** A task that needs an OK does nothing until the owner looks, so it is worth a note. */
  private noteQuestions(): void {
    const asking = this.agent
      .list(standingOrderContext('report'))
      .filter((t) => t.status === 'queued' && t.held?.kind === 'ask')
      .map((t) => t.id);
    const before = this.asked;
    this.asked = new Set(asking);
    if (before && asking.some((id) => !before.has(id))) this.note('Something waits for your OK.');
  }

  private note(text: string): void {
    if (this.meta.get(DESKTOP_KEY) !== 'off') this.desktop(text);
  }

  private find(ctx: AuthorizationContext, { taskIds }: FollowUp): AgentTask[] {
    return taskIds.flatMap((id) => this.agent.find(ctx, id) ?? []);
  }

  private end(id: string, state: 'done' | 'dropped'): boolean {
    return this.followUps.end(id, state, this.clock().toISOString());
  }
}
