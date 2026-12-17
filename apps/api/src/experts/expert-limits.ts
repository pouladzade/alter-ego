import { Inject, Injectable } from '@nestjs/common';
import type { AgentTaskKind, ExpertEffect } from '@alter-ego/shared';
import { OUTGOING_EFFECTS, expertEffectSchema } from '@alter-ego/shared';
import {
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
} from '@alter-ego/storage';
import type { ActivityLedgerRow, DatabaseConnection } from '@alter-ego/storage';
import type { LoadedExpert } from './expert-loader';
import { ExpertRegistry, defaultExpertSources } from './expert-registry';
import { evaluateLimits, NO_USAGE } from './limit-evaluator';
import type { Usage, Usages, Verdict } from './limit-evaluator';
import { taskOfKind } from './task-map';

const DAY_MS = 86_400_000;

/** Document groups that go to the recipient of the task without a question (docs/26): the CV. */
const FREE_GROUPS = ['work'];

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

const refuse = (sentence: string): Verdict => ({
  decision: 'refuse',
  sentence,
  waitSeconds: null,
  countOnly: false,
});

/**
 * Applies the owner's limits to one real task: which expert it belongs to, what it
 * has used, and where it goes. Asked when a task starts and again right before the
 * final button, so a limit changed in between still counts.
 */
@Injectable()
export class ExpertLimits {
  constructor(
    @Inject(ExpertRegistry) private readonly registry: ExpertRegistry,
    @Inject(ExpertRepository) private readonly records: ExpertRepository,
    @Inject(LimitRuleRepository) private readonly rules: LimitRuleRepository,
    @Inject(ExpertActivityRepository) private readonly activity: ExpertActivityRepository,
  ) {}

  /** May a task of this kind go ahead now? `ignorePace` asks the same without pauses and breaks. */
  judge(
    kind: AgentTaskKind,
    payload: Record<string, unknown>,
    now: Date,
    ignorePace = false,
  ): Verdict {
    const { expert: id, task: taskId } = taskOfKind(kind);
    const expert = this.registry.get(id);
    const task = expert?.manifest.tasks.find((t) => t.id === taskId);
    if (!expert || !task) {
      return refuse('The expert for this task could not be loaded.');
    }
    if (!this.records.get(id)?.on) {
      return refuse(`${expert.manifest.name} is switched off.`);
    }
    const { sites, needs } = expert.manifest;
    const to = payload['to'];
    return evaluateLimits({
      step: {
        expert: id,
        effects: task.effects,
        site: sites.length === 1 ? (sites[0] ?? null) : null,
        recipients: typeof to === 'string' ? [to] : null,
        amount: null,
        documentsAllowed: needs.documents.every((group) => FREE_GROUPS.includes(group)),
      },
      rules: this.rules.forExpert(id).map((r) => r.rule),
      suggestions: expert.manifest.suggested_limits,
      usages: this.usages(expert, now),
      now,
      ignorePace,
    });
  }

  /** Use so far: this expert per effect, and all outgoing actions of all experts together. */
  usages(expert: LoadedExpert, now: Date): Usages {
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
      expertEffectSchema.options.map((e) => [
        e,
        effectRows.has(e) ? usageOf(effectRows.get(e) ?? [], now) : NO_USAGE,
      ]),
    ) as Record<ExpertEffect, Usage>;
    return { effects, outgoing: usageOf(rows, now) };
  }
}

/** The same limits without the Nest container, for tools and tests. */
export function createExpertLimits(db: DatabaseConnection, clock: () => Date): ExpertLimits {
  const records = new ExpertRepository(db);
  const registry = new ExpertRegistry(defaultExpertSources({}), records, clock);
  registry.reload();
  return new ExpertLimits(
    registry,
    records,
    new LimitRuleRepository(db),
    new ExpertActivityRepository(db),
  );
}
