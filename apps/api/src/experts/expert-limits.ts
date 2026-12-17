import { Inject, Injectable } from '@nestjs/common';
import type { AgentTask, AgentTaskKind, ExpertEffect, TaskAbout } from '@alter-ego/shared';
import { OUTGOING_EFFECTS, expertEffectSchema } from '@alter-ego/shared';
import {
  ExpertActivityRepository,
  ExpertRepository,
  LimitRuleRepository,
  VaultRepository,
} from '@alter-ego/storage';
import type { ActivityLedgerRow, DatabaseConnection } from '@alter-ego/storage';
import { chosenFiles, documentOf } from './chosen-files';
import type { LoadedExpert } from './expert-loader';
import { ExpertRegistry, defaultExpertSources } from './expert-registry';
import { evaluateLimits, NO_USAGE } from './limit-evaluator';
import type { Usage, Usages, Verdict } from './limit-evaluator';
import { inputOfTask, taskOf, taskOfRow } from './task-map';
import { aboutOf, canCarryOut, planOf } from './task-plan';
import type { TaskPlan } from './task-plan';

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
    @Inject(VaultRepository) private readonly vault: VaultRepository,
  ) {}

  /** What the owner still has to choose before this task can start, as a sentence; or null. */
  missingFile(expert: LoadedExpert, taskId: string): string | null {
    const settings = this.records.getSettings(expert.manifest.id) ?? {};
    const missing = chosenFiles(expert, taskId, settings, this.vault).find((c) => c.file === null);
    return missing
      ? `No file is chosen for "${missing.label}". Choose it on the page of ${expert.manifest.name}, under Settings.`
      : null;
  }

  /** Whether this is the id of a document that still exists. */
  hasDocument(id: unknown): boolean {
    return documentOf(id, this.vault) !== null;
  }

  /** May a task of this kind go ahead now? `ignorePace` asks the same without pauses and breaks. */
  judge(
    kind: AgentTaskKind,
    payload: Record<string, unknown>,
    now: Date,
    ignorePace = false,
  ): Verdict {
    const { expert: id, task: taskId } = taskOf(kind, payload);
    const expert = this.registry.get(id);
    const task = expert?.manifest.tasks.find((t) => t.id === taskId);
    if (!expert || !task) {
      return refuse('The expert for this task could not be loaded.');
    }
    if (!this.records.get(id)?.on) {
      return refuse(`${expert.manifest.name} is switched off.`);
    }
    const missing = this.missingFile(expert, taskId);
    if (missing !== null) {
      return refuse(missing);
    }
    const { sites, needs } = expert.manifest;
    const to = payload['to'];
    return evaluateLimits({
      step: {
        expert: id,
        effects: task.effects,
        // Where a link leads is not known before it is opened.
        site: task.follow === undefined && sites.length === 1 ? (sites[0] ?? null) : null,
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

  /** How an `expert_task` is carried out, from the expert's files; null when it cannot be. */
  plan(kind: AgentTaskKind, payload: Record<string, unknown>, now: Date): TaskPlan | null {
    if (kind !== 'expert_task') {
      return null;
    }
    const { expert: id, task: taskId } = taskOf(kind, payload);
    const expert = this.registry.get(id);
    const task = expert?.manifest.tasks.find((t) => t.id === taskId);
    return expert && task && canCarryOut(expert.manifest, task)
      ? planOf(expert, task, inputOfTask(kind, payload), now)
      : null;
  }

  /** How an `expert_task` is shown; null for the fixed kinds and for a removed expert. */
  about(task: AgentTask): TaskAbout | null {
    if (task.kind !== 'expert_task') {
      return null;
    }
    const expert = this.registry.get(taskOf(task.kind, task.payload).expert);
    return expert ? aboutOf(expert, task) : null;
  }

  /** Use so far: this expert per effect, and all outgoing actions of all experts together. */
  usages(expert: LoadedExpert, now: Date): Usages {
    const from = new Date(
      Math.min(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1), now.getTime() - DAY_MS),
    );
    const rows = this.activity.ledgerRows(from.toISOString(), '9999-12-31T00:00:00.000Z');
    const effectRows = new Map<ExpertEffect, ActivityLedgerRow[]>();
    for (const row of rows) {
      const owner = taskOfRow(row);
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
    new VaultRepository(db),
  );
}
