import type {
  ExpertEffect,
  LimitMode,
  LimitRule,
  LimitTarget,
  LimitValues,
} from '@alter-ego/shared';
import { OUTGOING_EFFECTS } from '@alter-ego/shared';
import { formatMinor } from './money';
import { EFFECT_VERB } from './limit-text';

/*
 * The limit evaluator: docs/28 section 5, as one pure function.
 *
 * It answers one question: may this step go ahead alone? It reads nothing and
 * writes nothing. `ExpertLimits` passes in the facts below, when a task starts
 * and again at the moment of sending; a fact that is missing is never assumed,
 * and the answer is then "ask".
 *
 * The rules, in the order of the specification:
 *  1. For each effect, the owner's rule for this expert, else the owner's rule
 *     for `*`, else the starting mode.
 *  2. The expert's suggestion for that effect counts as one more rule, but only
 *     while the owner has set no rule for it. It is judged on its own, so it
 *     can make the answer stricter and never looser.
 *  3. Every owner rule for `outgoing` (this expert and `*`) applies in addition
 *     to each outgoing effect, as a total over all experts.
 *  4. Every rule that applies is judged alone and the strictest answer wins:
 *     refuse, then wait, then ask, then alone.
 */

export type Decision = 'alone' | 'ask' | 'wait' | 'refuse';

export interface Verdict {
  decision: Decision;
  /** One plain sentence for the owner. */
  sentence: string;
  /** Only for `wait`: how long. */
  waitSeconds: number | null;
  /** Only a used-up count stands in the way, so it can go later without a question. */
  countOnly: boolean;
}

/** The starting mode of each effect, when the owner has set no rule. */
export const STARTING_MODE: Readonly<Record<ExpertEffect, LimitMode>> = {
  observe: 'alone',
  draft: 'alone',
  local_write: 'alone',
  local_exec: 'alone',
  local_privileged: 'ask',
  communicate: 'alone',
  submit: 'alone',
  publish: 'ask',
  pay: 'ask',
  disclose: 'alone',
  delete: 'ask',
  commit: 'blocked',
};

export interface Money {
  minor: number;
  currency: string;
}

/** What is about to happen. Optional facts that are left out count as "no". */
export interface Step {
  expert: string;
  effects: readonly ExpertEffect[];
  /** The site it happens on; null when not known. */
  site: string | null;
  /** Who it goes to; null when not known, an empty list when there is nobody. */
  recipients: readonly string[] | null;
  /** The amount, read by the core; null when it could not be read. */
  amount: Money | null;
  /** `local_write`: the change can be undone. */
  undo?: boolean;
  /** `local_exec`: it runs in the sandbox. */
  sandbox?: boolean;
  /** `local_privileged`: it is a routine command the owner allowed. */
  routineAllowed?: boolean;
  /** `disclose`: every document going along may go to this recipient. */
  documentsAllowed?: boolean;
  /** `disclose`: how many vault items go along, and whether a task pass covers them. */
  vaultItems?: number;
  taskPass?: boolean;
}

/** What one scope has used. Failed attempts count as uses; only money ignores them. */
export interface Usage {
  today: number;
  month: number;
  /** Money held today and this month, by currency. Currencies are never added. */
  money: Readonly<Record<string, { today: number; month: number }>>;
  /** Times of earlier actions, newest first; enough to see a whole break window. */
  recent: readonly Date[];
}

export const NO_USAGE: Usage = { today: 0, month: 0, money: {}, recent: [] };

export interface Usages {
  /** One entry for every effect: the use by this expert. */
  effects: Readonly<Record<ExpertEffect, Usage>>;
  /** All outgoing actions of all experts together. */
  outgoing: Usage;
}

/** An expert's suggestion; applied only where it is stricter. */
export type Suggestion = { effect: LimitTarget } & LimitValues;

export interface EvaluateInput {
  step: Step;
  /** The owner's rules: any expert, `*`, and `outgoing`. Others are ignored. */
  rules: readonly LimitRule[];
  suggestions: readonly Suggestion[];
  usages: Usages;
  now: Date;
  starting?: Readonly<Record<ExpertEffect, LimitMode>>;
  /** Leave out pauses and breaks: what would still hold the step once they are over? */
  ignorePace?: boolean;
}

type Severity = 'ask' | 'wait' | 'refuse';
const RANK: Record<Severity, number> = { ask: 1, wait: 2, refuse: 3 };

interface Finding {
  severity: Severity;
  sentence: string;
  seconds: number;
  /** A count is used up: the only thing that passes by itself. */
  count?: boolean;
}

interface RuleSet {
  /** What it is about, for the sentence. */
  name: string;
  effect: LimitTarget;
  values: LimitValues;
  usage: Usage;
}

const finding = (severity: Severity, sentence: string, seconds = 0): Finding => ({
  severity,
  sentence,
  seconds,
});

const usedUp = (sentence: string): Finding => ({ ...finding('ask', sentence), count: true });

const lower = (list: readonly string[]): string[] => list.map((item) => item.toLowerCase());

function ownerRule(
  rules: readonly LimitRule[],
  expert: string,
  effect: LimitTarget,
): LimitRule | undefined {
  return (
    rules.find((r) => r.expert === expert && r.effect === effect) ??
    rules.find((r) => r.expert === '*' && r.effect === effect)
  );
}

/** Pause between actions and the break after a run of them. */
function checkPace(set: RuleSet, now: Date): Finding | null {
  const last = set.usage.recent[0];
  if (last === undefined) {
    return null;
  }
  const sinceLast = (now.getTime() - last.getTime()) / 1000;
  const pause = set.values.minSecondsBetween;
  if (pause !== undefined && sinceLast < pause) {
    const seconds = Math.ceil(pause - sinceLast);
    return finding(
      'wait',
      `${set.name}: too soon after the last one, wait ${seconds} seconds.`,
      seconds,
    );
  }
  const rest = set.values.breakAfter;
  if (rest !== undefined) {
    const gapMs = rest.minutes * 60_000;
    // A run is a series of actions with gaps shorter than the break.
    let run = 1;
    for (let i = 1; i < set.usage.recent.length; i += 1) {
      const newer = set.usage.recent[i - 1];
      const older = set.usage.recent[i];
      if (
        newer === undefined ||
        older === undefined ||
        newer.getTime() - older.getTime() >= gapMs
      ) {
        break;
      }
      run += 1;
    }
    const sinceMs = now.getTime() - last.getTime();
    if (run >= rest.count && sinceMs < gapMs) {
      const seconds = Math.ceil((gapMs - sinceMs) / 1000);
      return finding(
        'wait',
        `${set.name}: a break after ${rest.count} in a row, wait ${seconds} seconds.`,
        seconds,
      );
    }
  }
  return null;
}

function checkCounts(set: RuleSet): Finding | null {
  const { perDay, perMonth } = set.values;
  if (perDay !== undefined && set.usage.today >= perDay) {
    return usedUp(`${set.name}: today's limit of ${perDay} is used up.`);
  }
  if (perMonth !== undefined && set.usage.month >= perMonth) {
    return usedUp(`${set.name}: this month's limit of ${perMonth} is used up.`);
  }
  return null;
}

function checkMoney(set: RuleSet, step: Step): Finding | null {
  const budget = set.values.money;
  if (budget === undefined || !step.effects.includes('pay')) {
    return null;
  }
  const amount = step.amount;
  if (amount === null) {
    return finding('ask', `${set.name}: the amount could not be read, so it asks.`);
  }
  if (amount.currency !== budget.currency) {
    return finding(
      'ask',
      `${set.name}: the budget is in ${budget.currency}, this is in ${amount.currency}.`,
    );
  }
  const price = formatMinor(amount.minor, amount.currency);
  if (budget.perAction !== undefined && amount.minor > budget.perAction) {
    return finding(
      'ask',
      `${set.name}: ${price} is above the ${formatMinor(budget.perAction, budget.currency)} allowed each time.`,
    );
  }
  const used = set.usage.money[budget.currency] ?? { today: 0, month: 0 };
  if (budget.perDay !== undefined && used.today + amount.minor > budget.perDay) {
    return finding(
      'ask',
      `${set.name}: ${price} would go over the daily budget of ${formatMinor(budget.perDay, budget.currency)}.`,
    );
  }
  if (budget.perMonth !== undefined && used.month + amount.minor > budget.perMonth) {
    return finding(
      'ask',
      `${set.name}: ${price} would go over the monthly budget of ${formatMinor(budget.perMonth, budget.currency)}.`,
    );
  }
  return null;
}

function checkPlaces(set: RuleSet, step: Step): Finding | null {
  const { sites, recipients } = set.values;
  if (sites !== undefined) {
    if (step.site === null) {
      return finding('ask', `${set.name}: the site is not known, so it asks.`);
    }
    if (!lower(sites).includes(step.site.toLowerCase())) {
      return finding('ask', `${set.name}: ${step.site} is not one of the sites it may use alone.`);
    }
  }
  if (recipients !== undefined) {
    if (step.recipients === null) {
      return finding('ask', `${set.name}: the recipient is not known, so it asks.`);
    }
    const allowed = lower(recipients);
    const other = step.recipients.find((r) => !allowed.includes(r.toLowerCase()));
    if (other !== undefined) {
      return finding('ask', `${set.name}: ${other} is not on the list it may write to alone.`);
    }
  }
  return null;
}

/** The first thing that stops one rule from letting the step go ahead alone, in the order of docs/28. */
function judge(
  set: RuleSet,
  { step, now, ignorePace }: EvaluateInput,
  needs: () => string | null,
): Finding | null {
  if (set.values.mode === 'blocked') {
    return finding('refuse', `${set.name}: blocked.`);
  }
  const pace = ignorePace === true ? null : checkPace(set, now);
  if (pace) {
    return pace;
  }
  if (set.values.mode === 'ask') {
    return finding('ask', `${set.name}: asks every time.`);
  }
  if (set.effect === 'commit') {
    return finding('ask', `${set.name}: this is never done alone.`);
  }
  const missing = needs();
  if (missing !== null) {
    return finding('ask', `${set.name}: ${missing}`);
  }
  // Counts last: anything else asks the owner, a count also passes by itself.
  return checkMoney(set, step) ?? checkPlaces(set, step) ?? checkCounts(set);
}

/**
 * What "alone" needs for one effect, or null when it is there. Only the owner's
 * rules count: a suggestion cannot supply a count or a budget.
 */
function missingNeed(
  effect: ExpertEffect,
  step: Step,
  ownerEffectRule: LimitRule | undefined,
  ownerOutgoing: readonly LimitRule[],
): string | null {
  switch (effect) {
    case 'local_write':
      return step.undo === true ? null : 'there is no way to undo it, so it asks.';
    case 'local_exec':
      return step.sandbox === true ? null : 'it does not run in the sandbox, so it asks.';
    case 'local_privileged':
      return step.routineAllowed === true ? null : 'it is not a routine command you allowed.';
    case 'communicate':
    case 'submit':
    case 'publish': {
      const counted = [ownerEffectRule, ...ownerOutgoing].some((r) => r?.perDay !== undefined);
      return counted ? null : 'no daily count is set, so it asks.';
    }
    case 'pay': {
      const money = ownerEffectRule?.money;
      const budget =
        money !== undefined &&
        (money.perAction !== undefined ||
          money.perDay !== undefined ||
          money.perMonth !== undefined);
      return budget ? null : 'no budget is set, so it asks.';
    }
    case 'disclose':
      if (step.documentsAllowed !== true) {
        return 'a document may not go to this recipient without asking.';
      }
      return (step.vaultItems ?? 0) === 0 || step.taskPass === true
        ? null
        : 'a vault item needs a task pass.';
    case 'observe':
    case 'draft':
    case 'delete':
    case 'commit':
      return null;
  }
}

/** The values of a suggestion without its target. */
function valuesOf(suggestion: Suggestion): LimitValues {
  const values: Record<string, unknown> = { ...suggestion };
  delete values['effect'];
  return values as LimitValues;
}

function ruleSetsFor(effect: ExpertEffect, input: EvaluateInput): [RuleSet, () => string | null][] {
  const { step, rules, suggestions, usages } = input;
  const starting = input.starting ?? STARTING_MODE;
  const sets: [RuleSet, () => string | null][] = [];
  const name = EFFECT_VERB[effect];

  const owner = ownerRule(rules, step.expert, effect);
  const ownerOutgoing = OUTGOING_EFFECTS.includes(effect)
    ? rules.filter((r) => r.effect === 'outgoing' && (r.expert === step.expert || r.expert === '*'))
    : [];
  const usage = usages.effects[effect];
  const needs = (): string | null => missingNeed(effect, step, owner, ownerOutgoing);

  const base: LimitValues = owner ?? { mode: starting[effect] };
  sets.push([{ name, effect, values: base, usage }, needs]);

  const suggestion = suggestions.find((s) => s.effect === effect);
  if (owner === undefined && suggestion !== undefined) {
    const values = valuesOf(suggestion);
    // Judged on its own, so it can only tighten. It never counts toward what "alone" needs.
    sets.push([{ name: `${name} (suggested by the expert)`, effect, values, usage }, () => null]);
  }

  if (OUTGOING_EFFECTS.includes(effect)) {
    const total = 'All outgoing actions together';
    for (const rule of ownerOutgoing) {
      sets.push([
        { name: total, effect: 'outgoing', values: rule, usage: usages.outgoing },
        () => null,
      ]);
    }
    const outgoingSuggestion = suggestions.find((s) => s.effect === 'outgoing');
    if (ownerOutgoing.length === 0 && outgoingSuggestion !== undefined) {
      const values = valuesOf(outgoingSuggestion);
      sets.push([
        {
          name: `${total} (suggested by the expert)`,
          effect: 'outgoing',
          values,
          usage: usages.outgoing,
        },
        () => null,
      ]);
    }
  }
  return sets;
}

/** A used-up count gives way to any other reason to ask. */
const weight = (found: Finding): number => RANK[found.severity] - (found.count === true ? 0.5 : 0);

/** May this step go ahead alone? Missing information always means "ask". */
export function evaluateLimits(input: EvaluateInput): Verdict {
  const { step } = input;
  if (step.effects.length === 0) {
    return {
      decision: 'ask',
      sentence: 'The step names no effect, so it asks.',
      waitSeconds: null,
      countOnly: false,
    };
  }
  let worst: Finding | null = null;
  let waitSeconds = 0;
  for (const effect of step.effects) {
    for (const [set, needs] of ruleSetsFor(effect, input)) {
      const found = judge(set, input, needs);
      if (found === null) {
        continue;
      }
      if (found.severity === 'wait') {
        waitSeconds = Math.max(waitSeconds, found.seconds);
      }
      if (worst === null || weight(found) > weight(worst)) {
        worst = found;
      }
    }
  }
  if (worst === null) {
    return {
      decision: 'alone',
      sentence: 'It can go ahead without asking.',
      waitSeconds: null,
      countOnly: false,
    };
  }
  if (worst.severity === 'wait') {
    return {
      decision: 'wait',
      sentence: worst.sentence,
      waitSeconds,
      countOnly: false,
    };
  }
  return {
    decision: worst.severity,
    sentence: worst.sentence,
    waitSeconds: null,
    countOnly: worst.count === true,
  };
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
