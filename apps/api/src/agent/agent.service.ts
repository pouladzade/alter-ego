import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
  AgentClaimBlock,
  AgentClaimResult,
  AgentEvent,
  AgentEventType,
  AgentSettings,
  AgentTask,
  CreateAgentTaskInput,
  ExpertTaskInput,
  UpdateAgentSettingsInput,
} from '@alter-ego/shared';
import { SUBMISSION_KINDS, characterText } from '@alter-ego/shared';
import { withNeutralNames, withoutProviderNames } from './provider-filter';
import { QUESTION_TYPING_MS, QUESTION_WAIT_MS } from './agent-prompt';
import type { EffectTarget, LedgerRow } from '@alter-ego/storage';
import {
  AgentEventRepository,
  AgentTaskRepository,
  AuditRepository,
  EffectLedgerRepository,
  effectTarget,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException, notFound } from '../errors';
import { ExpertLimits } from '../experts/expert-limits';
import type { TaskPlan } from '../experts/task-plan';
import type { ProfileExtractor } from './profile-extractor';
import { PROFILE_EXTRACTOR } from './profile-extractor';

function conflict(message: string): AppException {
  return new AppException('CONFLICT', message, 409);
}

/** The longest single wait of the browser tool, in seconds. */
const WAIT_AT_MOST = 30;

/** The pause between two actions, in a way the agent can really follow. */
function waitFor(seconds: number): string {
  const times = Math.ceil(seconds / WAIT_AT_MOST);
  const how =
    times > 1
      ? `${seconds} seconds: use the wait tool ${times} times, at most ${WAIT_AT_MOST} seconds each`
      : `${seconds} seconds`;
  return `Too soon after the last one. This pause is normal and no reason to stop. Wait ${how}. Then click again and go on.`;
}

/** Injectable clock so limit logic is testable without real waiting. */
export const AGENT_CLOCK = 'AGENT_CLOCK';
export type Clock = () => Date;

export type Permit = { ok: true } | { ok: false; reason: string };

/** How often one task may press its final button while the form is still open. */
const MAX_ATTEMPTS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

function blocked(reason: AgentClaimBlock, retryAfterSeconds: number | null): AgentClaimResult {
  return { task: null, blocked: reason, retryAfterSeconds };
}

/** Why a task may not go ahead now. */
interface Hold {
  block: 'daily_cap' | 'pacing' | 'break' | 'needs_owner' | 'blocked';
  seconds: number | null;
  sentence: string;
}

/** What the runner should hear when several tasks are held: the one that ends soonest by itself. */
const HOLD_ORDER: readonly Hold['block'][] = [
  'pacing',
  'break',
  'daily_cap',
  'needs_owner',
  'blocked',
];

/**
 * Control plane for the browser agent. The owner queues tasks and sets
 * limits; the agent claims one task at a time, performs it in the owner's
 * logged-in browser, and reports back. Limits apply to *submissions*
 * (LinkedIn applications and sent emails): a daily cap, a minimum pause
 * between submissions, and a break after a run of them. On top of that come the
 * owner's rules for each expert (`ExpertLimits`). They are checked when a
 * task starts and again at the moment of sending (`permit`), where the action is
 * written to the ledger before it happens. Any site warning reported by the
 * agent pauses everything until the owner resumes.
 */
/** A question of a running task that waits for the owner. Held in memory: it lives as long as the session. */
export interface PendingQuestion {
  id: string;
  text: string;
  askedAt: string;
  until: string;
  deliver: (answer: string | null) => void;
  /** Moves the time at which the clone answers by itself. */
  extend: (until: Date) => void;
  /** The owner has seen it on the screen; the full wait counts from then, once. */
  seen: boolean;
  /** The owner is writing the answer: the clone waits for it, up to a few minutes. */
  typing: boolean;
}

@Injectable()
export class AgentService {
  private readonly questions = new Map<string, PendingQuestion>();

  constructor(
    @Inject(AgentTaskRepository) private readonly tasks: AgentTaskRepository,
    @Inject(AgentEventRepository) private readonly events: AgentEventRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(EffectLedgerRepository) private readonly ledger: EffectLedgerRepository,
    @Inject(ExpertLimits) private readonly limits: Pick<ExpertLimits, 'judge' | 'plan' | 'about'>,
    @Inject(AGENT_CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(PROFILE_EXTRACTOR)
    private readonly extractor: ProfileExtractor | null = null,
  ) {}

  /* ------------------------------ owner side ------------------------------ */

  create(ctx: AuthorizationContext, input: CreateAgentTaskInput | ExpertTaskInput): AgentTask {
    requireOwner(ctx);
    const repeat = this.repeatOf(input.kind, input.payload);
    if (repeat !== null) {
      throw conflict(repeat);
    }
    const task = this.tasks.create(input.kind, input.payload);
    this.record('owner', 'agent_task.queued', task, input.kind);
    return this.withAbout(task);
  }

  list(ctx: AuthorizationContext): AgentTask[] {
    requireOwner(ctx);
    return this.tasks
      .list()
      .map((task) => this.withQuestion(this.withAbout(this.withHold(this.withEffect(task)))));
  }

  /** One task as the list shows it, or null. */
  find(ctx: AuthorizationContext, id: string): AgentTask | null {
    requireOwner(ctx);
    const task = this.tasks.get(id);
    return task ? this.withQuestion(this.withAbout(this.withHold(this.withEffect(task)))) : null;
  }

  /**
   * The owner allows this one task although a limit asks first or is used up. It
   * never overrides a block, the pause or the break.
   */
  approve(ctx: AuthorizationContext, id: string): AgentTask {
    requireOwner(ctx);
    const task = this.tasks.get(id);
    if (!task) {
      throw notFound('agent task', id);
    }
    if (!this.tasks.approve(id, this.clock().toISOString())) {
      throw conflict(`task is ${task.status}; only queued tasks can be allowed`);
    }
    this.record('owner', 'agent_task.approved', task, this.withHold(task).held?.sentence ?? null);
    return this.withHold(this.tasks.get(id) as AgentTask);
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

  /** A removed role does nothing more: its waiting tasks are cancelled. */
  cancelQueuedOf(ctx: AuthorizationContext, expert: string): void {
    requireOwner(ctx);
    for (const task of this.tasks.open('expert_task')) {
      if (task.payload['expert'] === expert && this.tasks.cancel(task.id)) {
        this.record('owner', 'agent_task.cancelled', task, 'its expert was removed');
      }
    }
  }

  /** The owner checked an unclear action and says whether it went out. */
  settle(ctx: AuthorizationContext, id: string, sent: boolean): AgentTask {
    requireOwner(ctx);
    const task = this.tasks.get(id);
    if (!task) {
      throw notFound('agent task', id);
    }
    const unclear = this.ledger.rowsOf(id).filter((row) => row.state === 'unknown');
    if (unclear.length === 0) {
      throw conflict('only an unclear result can be settled');
    }
    const at = this.clock().toISOString();
    for (const row of unclear) {
      this.ledger.settle(row.id, sent ? 'confirmed' : 'failed', at, 'settled by the owner');
    }
    this.record('owner', sent ? 'effect.confirmed' : 'effect.not_sent', task, null);
    return this.withEffect(task);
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
   * (search/read mail) are never rate limited here; submissions are. With `only`
   * the other tasks are left alone.
   */
  claim(only: ReadonlySet<string> | null = null): AgentClaimResult {
    const settings = this.tasks.getSettings();
    if (settings.paused) {
      return blocked('paused', null);
    }
    if (this.tasks.hasRunning()) {
      return blocked('busy', null);
    }
    const queued = this.tasks.queued().filter((task) => only?.has(task.id) ?? true);
    if (queued.length === 0) {
      return blocked('empty', null);
    }

    const holds: Hold[] = [];
    for (const task of queued) {
      const done = this.ledgerBlock(task);
      if (done !== null) {
        this.tasks.cancel(task.id);
        this.record('agent', 'agent_task.cancelled', task, done);
        this.recordEvent('status', `Skipped a queued task: ${done}`, { taskId: task.id });
        continue;
      }
      const hold = this.holdOf(task, settings);
      if (hold) {
        holds.push(hold);
        continue;
      }
      if (!this.tasks.markRunning(task.id)) {
        return blocked('busy', null);
      }
      const running = this.tasks.get(task.id) as AgentTask;
      this.record('agent', 'agent_task.started', running, null);
      return { task: this.withAbout(running), blocked: null, retryAfterSeconds: null };
    }
    for (const block of HOLD_ORDER) {
      const hold = holds.find((h) => h.block === block);
      if (hold) return blocked(hold.block, hold.seconds);
    }
    return blocked('empty', null);
  }

  complete(id: string, result: Record<string, unknown>): AgentTask {
    const task = this.requireRunning(id);
    this.confirmEffect(task);
    this.tasks.finish(id, 'succeeded', result, null);
    this.record('agent', 'agent_task.succeeded', task, null);
    return this.tasks.get(id) as AgentTask;
  }

  /** `warning` = site warning/CAPTCHA/restriction: pause everything. */
  fail(id: string, error: string, warning: boolean): AgentTask {
    const task = this.requireRunning(id);
    const open = this.ledger.rowsOf(id).filter((row) => row.state === 'reserved');
    if (open.length > 0) {
      // The final button was pressed, but nobody saw the result. Never repeat that blindly.
      for (const row of open) {
        this.ledger.settle(row.id, 'unknown', this.clock().toISOString(), error);
      }
      this.recordEvent(
        'error',
        'It is unclear whether this went out. Check it, then mark it in the task details.',
        { taskId: id },
      );
    }
    this.tasks.finish(id, 'failed', null, error);
    this.record('agent', 'agent_task.failed', task, error);
    if (warning) {
      this.tasks.pause(`site warning during ${task.kind}: ${error}`.slice(0, 500));
      this.record('agent', 'agent.paused_on_warning', task, error);
    }
    return this.tasks.get(id) as AgentTask;
  }

  /** How a task of a file-defined expert is carried out; null for the fixed kinds. */
  plan(task: AgentTask): TaskPlan | null {
    return this.limits.plan(task.kind, task.payload, this.clock());
  }

  /**
   * The check at the moment of sending. Everything is checked again here, and the
   * action is written down in the same step, before it happens. `seen` is what the
   * gate found on the page; only tasks of file-defined experts need it.
   */
  permit(taskId: string, seen: EffectTarget | null = null): Permit {
    const decision = this.ledger.atomically((): Permit => {
      const task = this.tasks.get(taskId);
      const plan = task ? this.plan(task) : null;
      const target = task ? (plan && seen ? seen : this.targetOf(task.kind, task.payload)) : null;
      if (task?.status !== 'running' || !target || (plan && plan.outgoing.length === 0)) {
        return { ok: false, reason: 'This task may not send anything.' };
      }
      const done = plan ? this.ledger.rowsOf(taskId).filter((r) => r.state !== 'failed').length : 0;
      /** A task that did part of its work ends well; the rest is for another day. */
      const ending =
        done > 0
          ? `Stop here and report ok=true with the ${done} you did.`
          : 'Report ok=false with this reason.';
      const settings = this.tasks.getSettings();
      if (settings.paused) {
        return { ok: false, reason: 'Autopilot is off. Stop and report ok=false.' };
      }
      const hold = this.holdOf(task, settings);
      if (hold?.block === 'blocked') {
        return { ok: false, reason: `${hold.sentence} Report ok=false.` };
      }
      const before = this.ledger.blocking(target.key);
      if (before) {
        if (before.taskId !== taskId || before.state !== 'reserved') {
          return {
            ok: false,
            reason: `${this.describeRepeat(before)} ${plan?.repeats ? 'Take another one.' : 'Report ok=false.'}`,
          };
        }
        if (before.attempts >= MAX_ATTEMPTS) {
          return {
            ok: false,
            reason: `The final button did not work. ${plan?.repeats ? 'Leave this one and take another.' : 'Report ok=false.'}`,
          };
        }
        this.ledger.countAttempt(before.id);
        return { ok: true };
      }
      if (plan && done >= plan.max) {
        return { ok: false, reason: `This task was for at most ${plan.max}. ${ending}` };
      }
      if (hold) {
        return {
          ok: false,
          reason:
            hold.block === 'pacing'
              ? waitFor(hold.seconds ?? WAIT_AT_MOST)
              : `The owner's limit does not allow this now (${hold.block}). ${ending}`,
        };
      }
      this.ledger.insert(taskId, target, 'reserved', this.clock().toISOString());
      return { ok: true };
    });
    this.audit.record({
      actor: 'agent',
      action: 'effect.permit',
      decision: decision.ok ? 'allow' : 'deny',
      targetType: 'agent_task',
      targetId: taskId,
      reason: decision.ok ? 'written to the ledger' : decision.reason,
    });
    return decision;
  }

  /** The page itself shows that an action happened; nobody's word is needed for it. */
  observed(taskId: string, key: string): void {
    const row = this.ledger.blocking(key);
    if (row?.taskId === taskId && row.state === 'reserved') {
      this.ledger.settle(row.id, 'confirmed', this.clock().toISOString(), 'seen on the page');
    }
  }

  /** Writes down, before it happens, which file of the owner goes to which website. */
  givesFile(task: AgentTask, file: string, site: string): void {
    this.record('agent', 'document.given', task, `${file} to ${site}`);
    this.recordEvent('status', `Gives "${file}" to ${site}.`, { taskId: task.id });
  }

  /** The permitted action certainly did not happen, so the place is free again. */
  release(taskId: string, note: string): void {
    const row = this.ledger.forTask(taskId);
    if (row?.state === 'reserved' && row.attempts === 1) {
      this.ledger.settle(row.id, 'failed', this.clock().toISOString(), note);
    }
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
      // The clone never names the technology it runs on (AGENTS.md).
      text: shownText(type, text),
      data: options.data ?? null,
      at: this.clock().toISOString(),
    });
  }

  /** What the owner and the clone said last, before this message. */
  talkBefore(ctx: AuthorizationContext, eventId: number, limit: number): AgentEvent[] {
    requireOwner(ctx);
    return this.events.talkBefore(eventId, limit).map(cleaned);
  }

  listEvents(
    ctx: AuthorizationContext,
    options: { afterId?: number; taskId?: string; limit?: number } = {},
  ): AgentEvent[] {
    requireOwner(ctx);
    return this.events.list(options).map(cleaned);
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
  /** Who the clone is, with the owner's name filled in: the start of every prompt. */
  identity(): string {
    const settings = this.tasks.getSettings();
    return characterText(settings.character, settings.profile);
  }

  /** The owner starts a new conversation: nothing said before it carries over, also after a restart. */
  markFreshStart(ctx: AuthorizationContext): AgentEvent {
    requireOwner(ctx);
    return this.recordEvent('status', 'New conversation. Nothing said before carries over.', {
      data: { fresh: true },
    });
  }

  /** Where the current conversation starts; 0 when the owner never started a new one. */
  freshStartId(): number {
    return this.events.latestFreshStart();
  }

  /** Internal: highest event id so far. */
  latestEventId(): number {
    return this.events.latestId();
  }

  /**
   * Puts a running task back in the queue when it was cut off before anything
   * went out; false when something may have gone out, so it must not be repeated.
   */
  putBack(id: string, why: string): boolean {
    const task = this.requireRunning(id);
    if (this.ledger.rowsOf(id).some((row) => row.state !== 'failed')) {
      return false;
    }
    this.tasks.requeue(id);
    this.record('agent', 'agent_task.put_back', task, why);
    this.recordEvent('status', `Back in the queue: ${why}`, { taskId: id });
    return true;
  }

  /**
   * Settles every task a previous process left `running`, so a crash can never
   * block the queue. A task that had sent nothing starts again, but only once
   * (`before` is the one that did): it may be what ended the app.
   */
  recoverInterrupted(before: string | null = null): string[] {
    const again: string[] = [];
    for (const task of this.tasks.running()) {
      if (task.id !== before && this.putBack(task.id, 'the app was restarted.')) {
        again.push(task.id);
        continue;
      }
      this.fail(task.id, 'interrupted: the app restarted while this task was running', false);
      this.recordEvent('error', `Task ${task.id} was interrupted by a restart and marked failed.`, {
        taskId: task.id,
      });
    }
    return again;
  }

  /* -------------------------------- ledger -------------------------------- */

  private withEffect(task: AgentTask): AgentTask {
    const rows = this.ledger.rowsOf(task.id);
    const last = rows.at(-1);
    if (!last) {
      return task;
    }
    // Several actions show as one state: anything the owner must check comes first.
    const state = (['unknown', 'reserved', 'confirmed'] as const).find((s) =>
      rows.some((r) => r.state === s),
    );
    return { ...task, effectState: state ?? last.state, effectAt: last.createdAt };
  }

  private withAbout(task: AgentTask): AgentTask {
    const about = this.limits.about(task);
    return about ? { ...task, about } : task;
  }

  /** What a task acts on, when that is known before it runs. */
  private targetOf(kind: AgentTask['kind'], payload: Record<string, unknown>): EffectTarget | null {
    return kind === 'expert_task'
      ? (this.limits.plan(kind, payload, this.clock())?.target(null) ?? null)
      : effectTarget(kind, payload);
  }

  private confirmEffect(task: AgentTask): void {
    const at = this.clock().toISOString();
    if (task.kind === 'expert_task') {
      // It may have found nothing to do, so a missing action is not a missing record.
      for (const open of this.ledger.rowsOf(task.id).filter((r) => r.state === 'reserved')) {
        this.ledger.settle(open.id, 'confirmed', at, 'reported and verified by the agent');
      }
      // A form that was sent by the button that opened it: it counts, and is never sent again.
      const link = this.plan(task)?.start ? this.targetOf(task.kind, task.payload) : null;
      if (link && this.ledger.rowsOf(task.id).every((r) => r.state === 'failed')) {
        this.ledger.insert(task.id, link, 'confirmed', at, 'reported without a permit');
        this.record('agent', 'effect.without_permit', task, null);
      }
      return;
    }
    const target = effectTarget(task.kind, task.payload);
    if (!target) {
      return;
    }
    const row = this.ledger.forTask(task.id);
    if (row?.state === 'reserved') {
      this.ledger.settle(row.id, 'confirmed', at, 'reported and verified by the agent');
      return;
    }
    // Reported as sent, but the gate never saw a final button: count it and say so.
    this.ledger.insert(task.id, target, 'confirmed', at, 'reported without a permit');
    this.record('agent', 'effect.without_permit', task, null);
  }

  private describeRepeat(row: LedgerRow): string {
    const day = row.createdAt.slice(0, 10);
    return row.state === 'confirmed'
      ? `This was already sent on ${day}.`
      : `An attempt on ${day} has an unclear result. The owner must check it first.`;
  }

  private ledgerBlock(task: AgentTask): string | null {
    const target = this.targetOf(task.kind, task.payload);
    const before = target ? this.ledger.blocking(target.key) : null;
    return before ? this.describeRepeat(before) : null;
  }

  /** Why this would be the same application or email again, or null. */
  private repeatOf(kind: AgentTask['kind'], payload: Record<string, unknown>): string | null {
    const target = this.targetOf(kind, payload);
    if (!target) {
      return null;
    }
    const same = (t: AgentTask): boolean => this.targetOf(t.kind, t.payload)?.key === target.key;
    if (this.tasks.open(kind).some(same)) {
      return 'The same one is already waiting in the queue or running.';
    }
    const before = this.ledger.blocking(target.key);
    return before ? this.describeRepeat(before) : null;
  }

  /* -------------------------------- limits -------------------------------- */

  /**
   * Why this task may not go ahead now, or null. The strictest answer counts.
   * With `ignorePace`, pauses and breaks are left out: they end by themselves.
   */
  private holdOf(task: AgentTask, settings: AgentSettings, ignorePace = false): Hold | null {
    const approved = task.approvedAt !== undefined;
    const verdict = this.limits.judge(task.kind, task.payload, this.clock(), ignorePace);
    const { sentence } = verdict;
    if (verdict.decision === 'refuse') {
      return { block: 'blocked', seconds: null, sentence };
    }
    if (task.payload['askFirst'] === true && !approved) {
      return {
        block: 'needs_owner',
        seconds: null,
        sentence: 'Your own words. They go out when you press the button.',
      };
    }
    const sends =
      SUBMISSION_KINDS.includes(task.kind) || (this.plan(task)?.outgoing.length ?? 0) > 0;
    const total = sends ? this.submissionGate(settings, approved) : null;
    if (total && total.block !== 'daily_cap' && !ignorePace) {
      return total;
    }
    if (verdict.decision === 'wait') {
      return { block: 'pacing', seconds: verdict.waitSeconds, sentence };
    }
    if (verdict.decision === 'ask' && !approved && !verdict.countOnly) {
      return { block: 'needs_owner', seconds: null, sentence };
    }
    if (total?.block === 'daily_cap') {
      return total;
    }
    return verdict.decision === 'ask' && !approved
      ? { block: 'daily_cap', seconds: null, sentence }
      : null;
  }

  /**
   * The running task asks the owner a question only the owner answers. The runner gives
   * `deliver`, which takes the owner's exact text, or null when the owner does not answer.
   */
  ask(
    taskId: string,
    text: string,
    until: Date,
    deliver: (answer: string | null) => void,
    extend: (until: Date) => void = () => undefined,
  ): PendingQuestion | null {
    if (this.questions.has(taskId)) return null;
    const task = this.tasks.get(taskId);
    if (!task || task.status !== 'running') return null;
    const question: PendingQuestion = {
      id: randomUUID(),
      text,
      askedAt: this.clock().toISOString(),
      until: until.toISOString(),
      deliver,
      extend,
      seen: false,
      typing: false,
    };
    this.questions.set(taskId, question);
    this.record('agent', 'agent_task.question_asked', task, text);
    this.recordEvent('status', `It asks you: ${text}`, { taskId, data: { question: question.id } });
    return question;
  }

  /**
   * The owner sees the question, or starts typing the answer. Seeing it gives the full short wait
   * from now, once; typing makes the clone wait for the answer, up to a few minutes.
   */
  holdQuestion(ctx: AuthorizationContext, taskId: string, typing: boolean): AgentTask {
    requireOwner(ctx);
    const question = this.questions.get(taskId);
    if (!this.tasks.get(taskId)) throw notFound('agent task', taskId);
    if (!question) throw conflict('no question waits for an answer in this task');
    const now = this.clock().getTime();
    let until = Date.parse(question.until);
    if (typing && !question.typing) {
      question.typing = true;
      until = Math.max(until, now + QUESTION_TYPING_MS);
    } else if (!typing && !question.seen) {
      until = Math.max(until, now + QUESTION_WAIT_MS);
    }
    question.seen = true;
    if (until !== Date.parse(question.until)) {
      question.until = new Date(until).toISOString();
      question.extend(new Date(until));
    }
    return this.find(ctx, taskId) as AgentTask;
  }

  /** The owner's exact text goes to the running task. */
  answerQuestion(ctx: AuthorizationContext, taskId: string, answer: string): AgentTask {
    requireOwner(ctx);
    const question = this.takeQuestion(taskId);
    const task = this.tasks.get(taskId) as AgentTask;
    this.record('owner', 'agent_task.question_answered', task, answer);
    this.recordEvent('status', `You answered: ${answer}`, { taskId });
    question.deliver(answer);
    return this.find(ctx, taskId) as AgentTask;
  }

  /** The owner does not answer: the task leaves the question and ends without sending. */
  declineQuestion(ctx: AuthorizationContext, taskId: string): AgentTask {
    requireOwner(ctx);
    const question = this.takeQuestion(taskId);
    this.record('owner', 'agent_task.question_declined', this.tasks.get(taskId) as AgentTask, null);
    this.recordEvent('status', 'You did not answer. Nothing is sent.', { taskId });
    question.deliver(null);
    return this.find(ctx, taskId) as AgentTask;
  }

  /** Ends the wait without the owner, such as when time is up or the task stops. */
  dropQuestion(taskId: string, why: string | null): PendingQuestion | null {
    const question = this.questions.get(taskId) ?? null;
    if (question === null) return null;
    this.questions.delete(taskId);
    if (why !== null) {
      this.record(
        'agent',
        'agent_task.question_declined',
        this.tasks.get(taskId) as AgentTask,
        why,
      );
      this.recordEvent('status', why, { taskId });
    }
    return question;
  }

  private takeQuestion(taskId: string): PendingQuestion {
    const question = this.questions.get(taskId);
    if (!this.tasks.get(taskId)) throw notFound('agent task', taskId);
    if (!question) throw conflict('no question waits for an answer in this task');
    this.questions.delete(taskId);
    return question;
  }

  private withQuestion(task: AgentTask): AgentTask {
    const question = task.status === 'running' ? this.questions.get(task.id) : undefined;
    if (!question) return task;
    const { id, text, askedAt, until, typing } = question;
    return { ...task, question: { id, text, askedAt, until, typing } };
  }

  /** Tells the owner why a queued task does not start by itself. Pauses are not worth a word. */
  private withHold(task: AgentTask): AgentTask {
    if (task.status !== 'queued') {
      return task;
    }
    const hold = this.holdOf(task, this.tasks.getSettings(), true);
    switch (hold?.block) {
      case 'needs_owner':
        return { ...task, held: { kind: 'ask', sentence: hold.sentence } };
      case 'daily_cap':
        return { ...task, held: { kind: 'limit', sentence: hold.sentence } };
      case 'blocked':
        return { ...task, held: { kind: 'blocked', sentence: hold.sentence } };
      default:
        return task;
    }
  }

  /** The one total over everything that goes out. An approved task may pass the count, never the pace. */
  private submissionGate(settings: AgentSettings, approved: boolean): Hold | null {
    const now = this.clock();
    const nowMs = now.getTime();

    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const today = this.ledger.timesSince(dayStart.toISOString());
    if (today.length >= settings.dailyCap && !approved) {
      return {
        block: 'daily_cap',
        seconds: Math.ceil((dayStart.getTime() + DAY_MS - nowMs) / 1000),
        sentence: `Today's total of ${settings.dailyCap} is used up.`,
      };
    }

    // Newest first, looking back far enough to see a full break window.
    const recent = this.ledger.timesSince(new Date(nowMs - DAY_MS).toISOString());
    const last = recent[0];
    if (last === undefined) {
      return null;
    }
    const lastMs = new Date(last).getTime();

    const sincePause = (nowMs - lastMs) / 1000;
    if (sincePause < settings.pacingSeconds) {
      return {
        block: 'pacing',
        seconds: Math.ceil(settings.pacingSeconds - sincePause),
        sentence: 'The pause after the last one is not over.',
      };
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
      return {
        block: 'break',
        seconds: Math.ceil((gapLimitMs - sinceBreakMs) / 1000),
        sentence: `The break after ${settings.breakAfter} in a row is not over.`,
      };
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

/** A reply saved before the provider filter existed is shown and replayed without the names too. */
function cleaned(event: AgentEvent): AgentEvent {
  const text = shownText(event.type, event.text);
  return text === event.text ? event : { ...event, text };
}

/** The clone's words lose any sentence naming the technology; error lines get neutral words. */
function shownText(type: AgentEvent['type'], text: string): string {
  if (type === 'assistant') return withoutProviderNames(text);
  if (type === 'error') return withNeutralNames(text);
  return text;
}
