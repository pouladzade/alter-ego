import { Inject, Injectable } from '@nestjs/common';
import type {
  AgentTask,
  ExpertEffect,
  ExpertPage,
  ExpertSummary,
  ExpertTaskView,
  LimitRule,
  LimitTarget,
  LimitValues,
  LimitView,
  ReportData,
  TaskCheck,
} from '@alter-ego/shared';
import {
  OUTGOING_EFFECTS,
  createAgentTaskInputSchema,
  expertEffectSchema,
  limitValuesSchema,
} from '@alter-ego/shared';
import {
  AuditRepository,
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
} from '@alter-ego/storage';
import type { ActivityLedgerRow } from '@alter-ego/storage';
import { AgentService } from '../agent/agent.service';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AppException, notFound, unsupported, validation } from '../errors';
import { checkObject } from './field-validator';
import { EXPERT_CLOCK, ExpertRegistry } from './expert-registry';
import type { LoadedExpert } from './expert-loader';
import { controlsFor } from './limit-controls';
import { evaluateLimits, NO_USAGE, STARTING_MODE } from './limit-evaluator';
import type { Suggestion, Usage, Usages } from './limit-evaluator';
import { EFFECT_LABEL, limitSentence } from './limit-text';
import { buildReport, isMonth, reportRange, standardReport } from './reports';
import { inputFieldOf, kindsOf, taskOfKind, toCandidate } from './task-map';

/** What the one total over all outgoing actions starts as: the values the app has always used. */
export const STARTING_OUTGOING: LimitValues = {
  mode: 'alone',
  perDay: 20,
  minSecondsBetween: 60,
  breakAfter: { count: 10, minutes: 15 },
};

const DAY_MS = 86_400_000;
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

/** The effect that counts a ledger row: the first outgoing one, `disclose` only when alone. */
function mainEffect(effects: readonly ExpertEffect[]): ExpertEffect | null {
  const outgoing = effects.filter((e) => OUTGOING_EFFECTS.includes(e));
  return outgoing.find((e) => e !== 'disclose') ?? outgoing[0] ?? null;
}

function usageOf(rows: readonly ActivityLedgerRow[], now: Date): Usage {
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const usage = { today: 0, month: 0, money: {} as Usage['money'], recent: [] as Date[] };
  const money: Record<string, { today: number; month: number }> = {};
  for (const row of [...rows].reverse()) {
    const at = new Date(row.createdAt);
    usage.recent.push(at);
    const inDay = at.getTime() >= dayStart;
    const inMonth = at.getTime() >= monthStart;
    usage.today += inDay ? 1 : 0;
    usage.month += inMonth ? 1 : 0;
    if (row.state !== 'failed' && row.amountMinor !== null && row.currency !== null) {
      const held = (money[row.currency] ??= { today: 0, month: 0 });
      held.today += inDay ? row.amountMinor : 0;
      held.month += inMonth ? row.amountMinor : 0;
    }
  }
  return { ...usage, money };
}

@Injectable()
export class ExpertsService {
  constructor(
    @Inject(ExpertRegistry) private readonly registry: ExpertRegistry,
    @Inject(ExpertRepository) private readonly records: ExpertRepository,
    @Inject(LimitRuleRepository) private readonly rules: LimitRuleRepository,
    @Inject(ExpertActivityRepository) private readonly activity: ExpertActivityRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(EXPERT_CLOCK) private readonly clock: () => Date,
  ) {}

  /* --------------------------------- reads --------------------------------- */

  list(ctx: AuthorizationContext): ExpertSummary[] {
    requireOwner(ctx);
    return this.registry.all().map((e) => this.summary(e));
  }

  page(ctx: AuthorizationContext, id: string): ExpertPage {
    requireOwner(ctx);
    return this.buildPage(this.require(id));
  }

  tasks(ctx: AuthorizationContext, id: string): AgentTask[] {
    requireOwner(ctx);
    this.require(id);
    const kinds = kindsOf(id);
    return this.agent.list(ctx).filter((task) => kinds.includes(task.kind));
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
    const kinds = kindsOf(id);
    const ledger = this.activity
      .ledgerRows(range.from, range.to)
      .filter((row) => kinds.includes(row.kind));
    const results = this.activity.results(kinds, range.from, range.to);
    const view = this.limitViewer(expert, now);
    return buildReport({
      expert,
      report,
      month: wanted,
      ledger,
      results,
      taskOf: (kind) => taskOfKind(kind).task,
      limit: (effect) => view(effect),
    });
  }

  /* --------------------------------- changes -------------------------------- */

  switch(ctx: AuthorizationContext, id: string, on: boolean): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    this.records.setOn(id, on, this.clock().toISOString());
    this.record('expert.switched', id, on ? 'on' : 'off');
    return this.buildPage(expert);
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
    return this.buildPage(expert);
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
    const holder = target === 'outgoing' ? '*' : id;
    this.rules.put(holder, target, values, 'owner', this.clock().toISOString());
    this.record('expert.limit.set', id, `${target}: ${JSON.stringify(values)}`);
    return this.buildPage(expert);
  }

  deleteLimit(ctx: AuthorizationContext, id: string, effect: string): ExpertPage {
    requireOwner(ctx);
    const expert = this.require(id);
    const target = this.limitTarget(expert, effect);
    if (target === 'outgoing') {
      this.rules.put('*', 'outgoing', STARTING_OUTGOING, 'start', this.clock().toISOString());
    } else {
      this.rules.remove(id, target);
    }
    this.record('expert.limit.reset', id, target);
    return this.buildPage(expert);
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
    const task = this.requireTask(expert, taskId);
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
      return refuse('Nothing can run this task yet: no capability for it is installed.');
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
    const now = this.clock();
    const sites = expert.manifest.sites;
    const verdict = evaluateLimits({
      step: {
        expert: id,
        effects: task.effects,
        site: sites.length === 1 ? (sites[0] ?? null) : null,
        recipients: null,
        amount: null,
      },
      rules: this.rules.forExpert(id).map((r) => r.rule),
      suggestions: suggestionsOf(expert),
      usages: this.usages(expert, now),
      now,
    });
    return { decision: verdict.decision, sentence: verdict.sentence, errors: {} };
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
      throw unsupported('nothing can run this task yet: no capability for it is installed');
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

  private summary(expert: LoadedExpert): ExpertSummary {
    const { manifest } = expert;
    const counts = this.activity.counts(kindsOf(manifest.id));
    return {
      id: manifest.id,
      version: manifest.version,
      name: manifest.name,
      summary: manifest.summary,
      on: this.records.get(manifest.id)?.on ?? false,
      running: counts.running,
      waiting: counts.waiting,
      unclear: counts.unclear,
      lastActivityAt: counts.lastActivityAt,
    };
  }

  /** Use so far: this expert per effect, and all outgoing actions of all experts together. */
  private usages(expert: LoadedExpert, now: Date): Usages {
    const from = new Date(
      Math.min(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1), now.getTime() - DAY_MS),
    );
    const rows = this.activity.ledgerRows(from.toISOString(), '9999-12-31T00:00:00.000Z');
    const effectRows = new Map<ExpertEffect, ActivityLedgerRow[]>();
    for (const row of rows) {
      const owner = taskOfKind(row.kind);
      if (owner.expert !== expert.manifest.id) continue;
      const task = expert.manifest.tasks.find((t) => t.id === owner.task);
      const effect = task ? mainEffect(task.effects) : null;
      if (effect) effectRows.set(effect, [...(effectRows.get(effect) ?? []), row]);
    }
    const effects = Object.fromEntries(
      EFFECT_ORDER.map((e) => [
        e,
        effectRows.has(e) ? usageOf(effectRows.get(e) ?? [], now) : NO_USAGE,
      ]),
    ) as Record<ExpertEffect, Usage>;
    return { effects, outgoing: usageOf(rows, now) };
  }

  private limitViewer(expert: LoadedExpert, now: Date): (target: LimitTarget) => LimitView {
    const stored = this.rules.forExpert(expert.manifest.id);
    const usages = this.usages(expert, now);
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

  private buildPage(expert: LoadedExpert): ExpertPage {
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
      expert: this.summary(expert),
      tasks,
      limits: targets.map((t) => view(t)),
      settings,
      reports:
        expert.reports.length > 0
          ? expert.reports.map((r) => ({ id: r.id, title: r.title }))
          : [{ id: 'standard', title: standardReport(expert).title }],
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
