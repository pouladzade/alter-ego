import { Inject, Injectable } from '@nestjs/common';
import type {
  AgentTask,
  ExpertPage,
  ExpertSummary,
  ExpertTaskItem,
  ExpertTaskView,
  LimitRule,
  LimitTarget,
  LimitValues,
  GeneralRules,
  LimitView,
  ReportData,
  RoleDefinition,
  TaskCheck,
} from '@alter-ego/shared';
import {
  OUTGOING_EFFECTS,
  createAgentTaskInputSchema,
  expertEffectSchema,
  limitValuesSchema,
  updateAgentSettingsInputSchema,
} from '@alter-ego/shared';
import {
  AuditRepository,
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
} from '@alter-ego/storage';
import type { OutgoingTotal } from '@alter-ego/storage';
import { AgentService } from '../agent/agent.service';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException, notFound, unsupported, validation } from '../errors';
import { checkObject } from './field-validator';
import { EXPERT_CLOCK, ExpertRegistry } from './expert-registry';
import type { LoadedExpert } from './expert-loader';
import { controlsFor } from './limit-controls';
import { ExpertLimits } from './expert-limits';
import { STARTING_MODE } from './limit-evaluator';
import type { Suggestion } from './limit-evaluator';
import { EFFECT_LABEL, limitSentence } from './limit-text';
import { buildReport, isMonth, reportRange, standardReport } from './reports';
import { roleId } from './role-files';
import { inputFieldOf, scopeOf, taskOf, taskOfRow, toCandidate } from './task-map';
import { canCarryOut } from './task-plan';

const NOT_RUNNABLE =
  'Nothing can run this task yet: no capability for it is installed. Paying, deleting and signing are not built.';

/** What the one total over all outgoing actions starts as: the values the app has always used. */
export const STARTING_OUTGOING: OutgoingTotal = {
  mode: 'alone',
  perDay: 20,
  minSecondsBetween: 60,
  breakAfter: { count: 10, minutes: 15 },
};

const EFFECT_ORDER = expertEffectSchema.options;

function conflict(message: string): AppException {
  return new AppException('CONFLICT', message, 409);
}

const MODE_RANK = { alone: 0, ask: 1, blocked: 2 } as const;

/** Whether a suggestion asks for more than the rule that holds now. */
export function isStricter(suggestion: LimitValues, base: LimitValues): boolean {
  if (MODE_RANK[suggestion.mode] > MODE_RANK[base.mode]) return true;
  const lower = (s: number | undefined, b: number | undefined): boolean =>
    s !== undefined && (b === undefined || s < b);
  if (lower(suggestion.perDay, base.perDay) || lower(suggestion.perMonth, base.perMonth)) {
    return true;
  }
  const s = suggestion.minSecondsBetween;
  if (s !== undefined && (base.minSecondsBetween === undefined || s > base.minSecondsBetween)) {
    return true;
  }
  const rest = suggestion.breakAfter;
  const baseRest = base.breakAfter;
  if (
    rest !== undefined &&
    (baseRest === undefined || rest.count < baseRest.count || rest.minutes > baseRest.minutes)
  ) {
    return true;
  }
  const money = suggestion.money;
  if (money !== undefined) {
    const own = base.money;
    if (own === undefined || own.currency !== money.currency) return true;
    if (
      lower(money.perAction, own.perAction) ||
      lower(money.perDay, own.perDay) ||
      lower(money.perMonth, own.perMonth)
    ) {
      return true;
    }
  }
  for (const key of ['sites', 'recipients'] as const) {
    const list = suggestion[key];
    const baseList = base[key];
    if (list !== undefined && (baseList === undefined || baseList.some((x) => !list.includes(x)))) {
      return true;
    }
  }
  return false;
}

@Injectable()
export class ExpertsService {
  constructor(
    @Inject(ExpertRegistry) private readonly registry: ExpertRegistry,
    @Inject(ExpertRepository) private readonly records: ExpertRepository,
    @Inject(LimitRuleRepository) private readonly rules: LimitRuleRepository,
    @Inject(ExpertActivityRepository) private readonly activity: ExpertActivityRepository,
    @Inject(ExpertLimits) private readonly limits: ExpertLimits,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(EXPERT_CLOCK) private readonly clock: () => Date,
  ) {}

  /* --------------------------------- reads --------------------------------- */

  list(ctx: AuthorizationContext): ExpertSummary[] {
    requireOwner(ctx);
    return this.registry.all().map((e) => this.summary(ctx, e));
  }

  page(ctx: AuthorizationContext, id: string): ExpertPage {
    requireOwner(ctx);
    return this.buildPage(ctx, this.require(id));
  }

  tasks(ctx: AuthorizationContext, id: string): ExpertTaskItem[] {
    requireOwner(ctx);
    this.require(id);
    return this.agent.list(ctx).flatMap((item) => {
      const { expert, task } = taskOf(item.kind, item.payload);
      return expert === id ? [{ ...item, task }] : [];
    });
  }

  report(ctx: AuthorizationContext, id: string, reportId: string, month?: string): ReportData {
    requireOwner(ctx);
    const expert = this.require(id);
    const now = this.clock();
    const wanted = month ?? now.toISOString().slice(0, 7);
    if (!isMonth(wanted)) {
      throw validation('month must look like 2026-12');
    }
    const report =
      expert.reports.find((r) => r.id === reportId) ??
      (expert.reports.length === 0 && reportId === 'standard' ? standardReport(expert) : null);
    if (!report) {
      throw notFound('report', reportId);
    }
    const range = reportRange(wanted);
    const ledger = this.activity
      .ledgerRows(range.from, range.to)
      .filter((row) => taskOfRow(row).expert === id);
    const results = this.activity.results(scopeOf(id), range.from, range.to);
    const view = this.limitViewer(expert, now);
    return buildReport({
      expert,
      report,
      month: wanted,
      ledger,
      results,
      taskOf: (row) => taskOfRow(row).task,
      limit: (effect) => view(effect),
    });
  }

  /* --------------------------------- changes -------------------------------- */

  switch(ctx: AuthorizationContext, id: string, on: boolean): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    this.records.setOn(id, on, this.clock().toISOString());
    this.record('expert.switched', id, on ? 'on' : 'off');
    return this.buildPage(ctx, expert);
  }

  saveSettings(ctx: AuthorizationContext, id: string, values: Record<string, unknown>): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    if (!expert.settings) {
      throw conflict('this expert has no settings');
    }
    const checked = checkObject(expert.settings, values);
    if (!checked.ok) {
      throw validation(`invalid settings: ${describeErrors(checked.errors)}`);
    }
    this.records.saveSettings(id, checked.value, this.clock().toISOString());
    this.record('expert.settings', id, JSON.stringify(checked.value));
    return this.buildPage(ctx, expert);
  }

  /** The owner's rules in words for one expert: followed, not guaranteed. */
  saveRules(ctx: AuthorizationContext, id: string, rules: readonly string[]): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    this.records.saveRules(id, rules, this.clock().toISOString());
    this.record('expert.rules', id, JSON.stringify(rules));
    return this.buildPage(ctx, expert);
  }

  generalRules(ctx: AuthorizationContext): GeneralRules {
    requireOwner(ctx);
    return { rules: this.records.rulesOf('*') };
  }

  saveGeneralRules(ctx: AuthorizationContext, rules: readonly string[]): GeneralRules {
    requireOwner(ctx);
    this.records.saveRules('*', rules, this.clock().toISOString());
    this.record('expert.rules', '*', JSON.stringify(rules));
    return this.generalRules(ctx);
  }

  /** A new role in the owner's words. `on` only when the owner made it on the screen. */
  createRole(ctx: AuthorizationContext, role: RoleDefinition, on: boolean): ExpertPage {
    requireOwner(ctx);
    const id = roleId(
      role.name,
      (wanted) => this.registry.get(wanted) !== null || this.records.get(wanted) !== null,
    );
    const at = this.clock().toISOString();
    this.records.ensure(id, on, at);
    return this.keepRole(ctx, id, role, 'expert.role.created');
  }

  /** `wordsOnly` keeps the limits as they are: the chat may change what a role is for, no more. */
  changeRole(
    ctx: AuthorizationContext,
    id: string,
    role: RoleDefinition,
    wordsOnly = false,
  ): ExpertPage {
    requireOwner(ctx);
    this.requireRole(id);
    return this.keepRole(ctx, id, role, 'expert.role.changed', !wordsOnly);
  }

  removeRole(ctx: AuthorizationContext, id: string): ExpertSummary[] {
    requireOwner(ctx);
    this.requireRole(id);
    this.agent.cancelQueuedOf(ctx, id);
    this.records.setOn(id, false, this.clock().toISOString());
    this.records.removeRole(id);
    this.registry.reload();
    this.record('expert.role.removed', id, 'its history stays');
    return this.list(ctx);
  }

  private requireRole(id: string): void {
    this.require(id);
    if (!this.records.role(id)) {
      throw conflict('only a role you made yourself can be changed or removed here');
    }
  }

  /** A role as it stands now: how it acts and how often come from its limits. */
  private liveRole(id: string): RoleDefinition | null {
    const role = this.records.role(id)?.definition;
    const [effect] = role?.may ?? [];
    const rule = effect ? this.rules.get(id, effect)?.rule : undefined;
    return role
      ? {
          ...role,
          mode: rule === undefined ? role.mode : rule.mode === 'alone' ? 'alone' : 'ask',
          perDay: rule?.perDay ?? role.perDay,
        }
      : null;
  }

  /** Saves the role, loads it like any other expert and writes its limits. */
  private keepRole(
    ctx: AuthorizationContext,
    id: string,
    role: RoleDefinition,
    action: string,
    setLimits = true,
  ): ExpertPage {
    const at = this.clock().toISOString();
    const before = this.records.role(id);
    const live = this.liveRole(id);
    this.records.saveRole(id, role, at);
    this.registry.reload();
    const expert = this.registry.get(id);
    if (!expert) {
      const problems = this.registry.skipped.find((s) => s.folder === id)?.problems ?? [];
      if (before) this.records.saveRole(id, before.definition, at);
      else this.records.removeRole(id);
      this.registry.reload();
      throw validation(`this role cannot be used: ${problems.join('; ')}`);
    }
    // A limit the owner set on the Limits page stays, unless it was changed in this form.
    const same = live !== null && live.mode === role.mode && live.perDay === role.perDay;
    for (const effect of setLimits ? role.may : []) {
      if (same && live.may.includes(effect)) continue;
      this.rules.put(id, effect, { mode: role.mode, perDay: role.perDay }, 'owner', at);
    }
    this.record(action, id, JSON.stringify(role));
    return this.buildPage(ctx, expert);
  }

  putLimit(ctx: AuthorizationContext, id: string, effect: string, body: unknown): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    const target = this.limitTarget(expert, effect);
    const parsed = limitValuesSchema.safeParse(body);
    if (!parsed.success) {
      throw validation(`invalid limit: ${parsed.error.issues[0]?.message ?? 'not valid'}`);
    }
    const values = parsed.data;
    const allowed: string[] = controlsFor(target);
    const refused = Object.keys(values).find((key) => key !== 'mode' && !allowed.includes(key));
    if (refused !== undefined) {
      throw validation(`"${EFFECT_LABEL[target]}" has no control "${refused}"`);
    }
    if (target === 'commit' && values.mode === 'alone') {
      throw validation('signing or accepting can never be done alone');
    }
    const at = this.clock().toISOString();
    if (target === 'outgoing') {
      this.rules.putTotal(completeTotal(values), 'owner', at);
    } else {
      this.rules.put(id, target, values, 'owner', at);
    }
    this.record('expert.limit.set', id, `${target}: ${JSON.stringify(values)}`);
    return this.buildPage(ctx, expert);
  }

  deleteLimit(ctx: AuthorizationContext, id: string, effect: string): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    const target = this.limitTarget(expert, effect);
    if (target === 'outgoing') {
      this.rules.putTotal(STARTING_OUTGOING, 'start', this.clock().toISOString());
    } else {
      this.rules.remove(id, target);
    }
    this.record('expert.limit.reset', id, target);
    return this.buildPage(ctx, expert);
  }

  /* --------------------------------- tasks --------------------------------- */

  /** What would happen if the owner started this task now. Changes nothing. */
  check(
    ctx: AuthorizationContext,
    id: string,
    taskId: string,
    input: Record<string, unknown>,
  ): TaskCheck {
    requireOwner(ctx);
    const expert = this.require(id);
    this.requireTask(expert, taskId);
    const refuse = (sentence: string): TaskCheck => ({ decision: 'refuse', sentence, errors: {} });
    const checked = this.validate(expert, taskId, input);
    if (!checked.ok) {
      return {
        decision: 'invalid',
        sentence: 'Some fields need attention.',
        errors: checked.errors,
      };
    }
    if (!this.records.get(id)?.on) {
      return refuse(`${expert.manifest.name} is switched off.`);
    }
    const candidate = toCandidate(id, taskId, checked.value);
    if (!candidate) {
      if (!canCarryOut(expert.manifest, this.requireTask(expert, taskId))) {
        return refuse(NOT_RUNNABLE);
      }
      const payload = { expert: id, task: taskId, input: checked.value };
      const answer = this.limits.judge('expert_task', payload, this.clock());
      return { decision: answer.decision, sentence: answer.sentence, errors: {} };
    }
    const parsed = createAgentTaskInputSchema.safeParse(candidate);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const name = String(issue.path[1] ?? '');
        errors[inputFieldOf(candidate.kind, name)] ??= issue.message;
      }
      return { decision: 'invalid', sentence: 'Some fields need attention.', errors };
    }
    const verdict = this.limits.judge(parsed.data.kind, parsed.data.payload, this.clock());
    return { decision: verdict.decision, sentence: verdict.sentence, errors: {} };
  }

  /** Whether the task may be started from there; the expert's file decides. */
  canStart(
    ctx: AuthorizationContext,
    id: string,
    taskId: string,
    from: 'owner' | 'chat' | 'schedule',
  ): boolean {
    requireOwner(ctx);
    return this.requireTask(this.require(id), taskId).can_start.includes(from);
  }

  /** Queues the task through the same route the agent board uses. */
  start(
    ctx: AuthorizationContext,
    id: string,
    taskId: string,
    input: Record<string, unknown>,
  ): AgentTask {
    requireOwner(ctx);
    const expert = this.require(id);
    this.requireTask(expert, taskId);
    if (!this.records.get(id)?.on) {
      throw conflict(`${expert.manifest.name} is switched off`);
    }
    const checked = this.validate(expert, taskId, input);
    if (!checked.ok) {
      throw validation(`invalid input: ${describeErrors(checked.errors)}`);
    }
    const candidate = toCandidate(id, taskId, checked.value);
    if (!candidate) {
      if (!canCarryOut(expert.manifest, this.requireTask(expert, taskId))) {
        throw unsupported(NOT_RUNNABLE);
      }
      return this.agent.create(ctx, {
        kind: 'expert_task',
        payload: { expert: id, task: taskId, input: checked.value },
      });
    }
    const parsed = createAgentTaskInputSchema.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const name = inputFieldOf(candidate.kind, String(issue?.path[1] ?? ''));
      throw validation(`invalid input: ${name}: ${issue?.message ?? 'not valid'}`);
    }
    return this.agent.create(ctx, parsed.data);
  }

  /* -------------------------------- internals ------------------------------- */

  private require(id: string): LoadedExpert {
    const expert = this.registry.get(id);
    if (!expert) {
      throw notFound('expert', id);
    }
    return expert;
  }

  private requireTask(
    expert: LoadedExpert,
    taskId: string,
  ): LoadedExpert['manifest']['tasks'][number] {
    const task = expert.manifest.tasks.find((t) => t.id === taskId);
    if (!task) {
      throw notFound('task', taskId);
    }
    return task;
  }

  private validate(expert: LoadedExpert, taskId: string, input: Record<string, unknown>) {
    const schema = expert.schemas[taskId]?.input;
    if (!schema) {
      throw notFound('task', taskId);
    }
    return checkObject(schema, input);
  }

  /** A row of the limits page must belong to this expert: one of its effects, or the total. */
  private limitTarget(expert: LoadedExpert, effect: string): LimitTarget {
    const effects = new Set(expert.manifest.tasks.flatMap((t) => t.effects));
    if (effect === 'outgoing') {
      if ([...effects].some((e) => OUTGOING_EFFECTS.includes(e))) {
        return 'outgoing';
      }
      throw validation('this expert has no outgoing effect');
    }
    const parsed = expertEffectSchema.safeParse(effect);
    if (!parsed.success || !effects.has(parsed.data)) {
      throw notFound('limit', effect);
    }
    return parsed.data;
  }

  private record(action: string, id: string, reason: string): void {
    this.audit.record({
      actor: 'owner',
      action,
      decision: 'allow',
      targetType: 'expert',
      targetId: id,
      reason: reason.slice(0, 500),
    });
  }

  private summary(ctx: AuthorizationContext, expert: LoadedExpert): ExpertSummary {
    const { manifest } = expert;
    const counts = this.activity.counts(scopeOf(manifest.id));
    return {
      id: manifest.id,
      version: manifest.version,
      name: manifest.name,
      summary: manifest.summary,
      icon: manifest.icon,
      on: this.records.get(manifest.id)?.on ?? false,
      running: counts.running,
      waiting: this.tasks(ctx, manifest.id).filter((t) => t.held?.kind === 'ask').length,
      unclear: counts.unclear,
      lastActivityAt: counts.lastActivityAt,
    };
  }

  private limitViewer(expert: LoadedExpert, now: Date): (target: LimitTarget) => LimitView {
    const stored = this.rules.forExpert(expert.manifest.id);
    const usages = this.limits.usages(expert, now);
    const suggestions = suggestionsOf(expert);
    return (target) => {
      const id = expert.manifest.id;
      const own = stored.find((s) => s.rule.expert === id && s.rule.effect === target);
      const all = stored.find((s) => s.rule.expert === '*' && s.rule.effect === target);
      const hold = own ?? all;
      const from: LimitView['from'] = own ? 'expert' : all?.source === 'owner' ? 'all' : 'start';
      const fallback: LimitValues =
        target === 'outgoing' ? { mode: 'ask' } : { mode: STARTING_MODE[target] };
      const rule = hold ? valuesOf(hold.rule) : fallback;
      const suggested = suggestions.find((s) => s.effect === target);
      const suggestion =
        suggested && !hold && isStricter(valuesOf(suggested), rule) ? valuesOf(suggested) : null;
      const usage = target === 'outgoing' ? usages.outgoing : usages.effects[target];
      const currency = rule.money?.currency ?? suggestion?.money?.currency;
      return {
        effect: target,
        label: EFFECT_LABEL[target],
        rule,
        from,
        suggestion,
        controls: controlsFor(target),
        used: {
          today: usage.today,
          month: usage.month,
          money: currency ? (usage.money[currency] ?? { today: 0, month: 0 }) : null,
        },
        sentence: limitSentence(target, rule),
      };
    };
  }

  private buildPage(ctx: AuthorizationContext, expert: LoadedExpert): ExpertPage {
    const { manifest } = expert;
    const view = this.limitViewer(expert, this.clock());
    const effects = new Set(manifest.tasks.flatMap((t) => t.effects));
    const targets: LimitTarget[] = [
      ...([...effects].some((e) => OUTGOING_EFFECTS.includes(e)) ? (['outgoing'] as const) : []),
      ...EFFECT_ORDER.filter((e) => effects.has(e)),
    ];
    const tasks: ExpertTaskView[] = manifest.tasks.flatMap((task) => {
      const schema = expert.schemas[task.id];
      return schema
        ? [
            {
              id: task.id,
              title: task.title,
              effects: task.effects,
              confirm: task.confirm,
              input: schema.input,
              result: schema.result,
            },
          ]
        : [];
    });
    let settings: ExpertPage['settings'] = null;
    if (expert.settings) {
      const saved = this.records.getSettings(manifest.id) ?? {};
      const checked = checkObject(expert.settings, saved);
      settings = { schema: expert.settings, values: checked.ok ? checked.value : {} };
    }
    return {
      expert: this.summary(ctx, expert),
      tasks,
      limits: targets.map((t) => view(t)),
      settings,
      reports:
        expert.reports.length > 0
          ? expert.reports.map((r) => ({ id: r.id, title: r.title }))
          : [{ id: 'standard', title: standardReport(expert).title }],
      rules: { own: this.records.rulesOf(manifest.id), general: this.records.rulesOf('*') },
      role: this.liveRole(manifest.id),
      permissions: {
        capabilities: manifest.capabilities,
        sites: manifest.sites,
        facts: manifest.needs.facts,
        documents: manifest.needs.documents,
        vault: manifest.needs.vault,
      },
    };
  }
}

/** The total always has a count, a pause and a break, inside what the Agent board allows. */
function completeTotal(values: LimitValues): OutgoingTotal {
  const { perDay, minSecondsBetween, breakAfter } = values;
  if (perDay === undefined || minSecondsBetween === undefined || breakAfter === undefined) {
    throw validation('the total needs a count per day, a pause and a break');
  }
  const numbers = updateAgentSettingsInputSchema.safeParse({
    dailyCap: perDay,
    pacingSeconds: minSecondsBetween,
    breakAfter: breakAfter.count,
    breakMinutes: breakAfter.minutes,
  });
  if (!numbers.success) {
    throw validation(
      'the total allows at most 500 a day, an hour of pause, and a break of 4 hours after at most 100',
    );
  }
  return { ...values, perDay, minSecondsBetween, breakAfter };
}

function valuesOf(rule: LimitRule | Suggestion): LimitValues {
  const values: Record<string, unknown> = { ...rule };
  delete values['expert'];
  delete values['effect'];
  return values as LimitValues;
}

function suggestionsOf(expert: LoadedExpert): Suggestion[] {
  return expert.manifest.suggested_limits;
}

function describeErrors(errors: Record<string, string>): string {
  return Object.entries(errors)
    .map(([name, message]) => `${name} ${message}`)
    .join('; ');
}
