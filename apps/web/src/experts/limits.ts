import type { LimitControl, LimitMode, LimitValues, LimitView } from '@alter-ego/shared';
import { formatMinor, formatMinorAmount, parseMinor } from './money';

/* ------------------------- editing one rule: the draft ---------------------- */

export interface LimitDraft {
  mode: LimitMode;
  perDay: string;
  perMonth: string;
  minSecondsBetween: string;
  breakCount: string;
  breakMinutes: string;
  currency: string;
  moneyPerAction: string;
  moneyPerDay: string;
  moneyPerMonth: string;
  sites: string[];
  recipients: string[];
}

const text = (n: number | undefined): string => (n === undefined ? '' : String(n));

export function limitDraft(values: LimitValues, fallbackCurrency = 'EUR'): LimitDraft {
  const money = values.money;
  const currency = money?.currency ?? fallbackCurrency;
  const major = (n: number | undefined): string =>
    n === undefined ? '' : formatMinorAmount(n, currency);
  return {
    mode: values.mode,
    perDay: text(values.perDay),
    perMonth: text(values.perMonth),
    minSecondsBetween: text(values.minSecondsBetween),
    breakCount: text(values.breakAfter?.count),
    breakMinutes: text(values.breakAfter?.minutes),
    currency,
    moneyPerAction: major(money?.perAction),
    moneyPerDay: major(money?.perDay),
    moneyPerMonth: major(money?.perMonth),
    sites: values.sites ?? [],
    recipients: values.recipients ?? [],
  };
}

export type DraftToValues =
  { ok: true; values: LimitValues } | { ok: false; errors: Record<string, string> };

function wholeNumber(
  value: string,
  max: number,
  key: string,
  errors: Record<string, string>,
  min = 0,
): number | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (!/^\d{1,6}$/.test(trimmed)) {
    errors[key] = 'Enter a whole number.';
    return undefined;
  }
  const n = Number(trimmed);
  if (n < min || n > max) {
    errors[key] = `Enter a number from ${min} to ${max}.`;
    return undefined;
  }
  return n;
}

/**
 * The rule the owner means. Only the controls the row offers are read; every
 * other value of the rule is kept as it is.
 */
export function limitValues(
  base: LimitValues,
  draft: LimitDraft,
  controls: readonly LimitControl[],
): DraftToValues {
  const errors: Record<string, string> = {};
  const next: LimitValues = { ...base, mode: draft.mode };
  const has = (control: LimitControl): boolean => controls.includes(control);

  const setCount = (control: 'perDay' | 'perMonth' | 'minSecondsBetween', max: number): void => {
    if (!has(control)) return;
    const n = wholeNumber(draft[control], max, control, errors);
    if (n === undefined) delete next[control];
    else next[control] = n;
  };
  setCount('perDay', 10_000);
  setCount('perMonth', 10_000);
  setCount('minSecondsBetween', 86_400);

  if (has('breakAfter')) {
    const count = wholeNumber(draft.breakCount, 10_000, 'breakCount', errors, 1);
    const minutes = wholeNumber(draft.breakMinutes, 1440, 'breakMinutes', errors);
    if (count === undefined && minutes === undefined) delete next.breakAfter;
    else if (count === undefined) errors['breakCount'] = 'Enter how many in a row.';
    else if (minutes === undefined) errors['breakMinutes'] = 'Enter the minutes of rest.';
    else next.breakAfter = { count, minutes };
  }

  if (has('money')) {
    const currency = draft.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) errors['currency'] = 'Use a three letter code, such as EUR.';
    const parts: { perAction?: number; perDay?: number; perMonth?: number } = {};
    const pairs = [
      ['perAction', 'moneyPerAction'],
      ['perDay', 'moneyPerDay'],
      ['perMonth', 'moneyPerMonth'],
    ] as const;
    for (const [key, field] of pairs) {
      if (draft[field].trim() === '') continue;
      const parsed = parseMinor(draft[field], currency);
      if (!parsed.ok) errors[field] = parsed.message;
      else if (parsed.minor > 100_000_000) errors[field] = 'This amount is too large.';
      else parts[key] = parsed.minor;
    }
    if (Object.keys(parts).length === 0) delete next.money;
    else next.money = { currency, ...parts };
  }

  const clean = (items: string[]): string[] => items.map((v) => v.trim()).filter((v) => v !== '');
  if (has('sites')) {
    const items = clean(draft.sites);
    if (items.length === 0) delete next.sites;
    else next.sites = items;
  }
  if (has('recipients')) {
    const items = clean(draft.recipients);
    if (items.length === 0) delete next.recipients;
    else next.recipients = items;
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, values: next };
}

/* ------------------------------ loosening --------------------------------- */

export interface LimitChange {
  label: string;
  from: string;
  to: string;
  /** What the change allows, in plain words. */
  effect: string;
}

const LEVEL: Record<LimitMode, number> = { blocked: 0, ask: 1, alone: 2 };
const MODE_WORD: Record<LimitMode, string> = { alone: 'Alone', ask: 'Ask', blocked: 'Blocked' };

/** Is `next` a bigger allowance than `old`? A missing limit is no limit. */
function raised(old: number | undefined, next: number | undefined): boolean {
  if (old === undefined) return false;
  return next === undefined || next > old;
}

/**
 * Every change in a rule that gives the clone more room. Tightening gives
 * none, so it needs no confirming click. Numbers only matter while the rule
 * lets the clone act alone.
 */
export function loosenings(old: LimitValues, next: LimitValues): LimitChange[] {
  const out: LimitChange[] = [];
  if (LEVEL[next.mode] > LEVEL[old.mode]) {
    out.push({
      label: 'Mode',
      from: MODE_WORD[old.mode],
      to: MODE_WORD[next.mode],
      effect:
        next.mode === 'alone'
          ? 'It could do this without asking you.'
          : 'It could do this after asking you.',
    });
  }
  if (next.mode !== 'alone') return out;

  const count = (label: string, a: number | undefined, b: number | undefined, unit: string) => {
    if (!raised(a, b)) return;
    out.push({
      label,
      from: String(a),
      to: b === undefined ? 'No own limit' : String(b),
      effect:
        b === undefined
          ? `There would be no ${unit} limit of its own.`
          : `It could do ${b - (a ?? 0)} more ${unit}.`,
    });
  };
  count('Each day', old.perDay, next.perDay, 'a day');
  count('Each month', old.perMonth, next.perMonth, 'a month');

  if ((old.minSecondsBetween ?? 0) > (next.minSecondsBetween ?? 0)) {
    out.push({
      label: 'Pause between two',
      from: `${old.minSecondsBetween} s`,
      to: `${next.minSecondsBetween ?? 0} s`,
      effect: 'Actions could follow each other faster.',
    });
  }

  const a = old.breakAfter;
  const b = next.breakAfter;
  if (a && (!b || b.count > a.count || b.minutes < a.minutes)) {
    out.push({
      label: 'Rest',
      from: `${a.minutes} min after ${a.count}`,
      to: b ? `${b.minutes} min after ${b.count}` : 'No rest',
      effect: 'It could work longer without a break.',
    });
  }

  const am = old.money;
  const bm = next.money;
  if (bm && (!am || am.currency !== bm.currency)) {
    const parts = [bm.perAction, bm.perDay, bm.perMonth].some((n) => n !== undefined);
    if (parts) {
      out.push({
        label: 'Budget',
        from: am ? describeMoney(am) : 'No budget, so it asks every time',
        to: describeMoney(bm),
        effect: 'It could spend within this budget without asking you.',
      });
    }
  } else if (am && bm) {
    const moneyChange = (
      label: string,
      x: number | undefined,
      y: number | undefined,
      effect: string,
    ) => {
      if (!raised(x, y)) return;
      out.push({
        label,
        from: formatMinor(x ?? 0, am.currency),
        to: y === undefined ? 'No limit' : formatMinor(y, bm.currency),
        effect,
      });
    };
    moneyChange('Each purchase', am.perAction, bm.perAction, 'A single purchase could cost more.');
    moneyChange('Each day', am.perDay, bm.perDay, 'It could spend more in a day.');
    moneyChange('Each month', am.perMonth, bm.perMonth, 'It could spend more in a month.');
  }

  places(out, 'Websites', 'Any website', old.sites, next.sites);
  places(out, 'Recipients', 'Anyone', old.recipients, next.recipients);

  return out;
}

/**
 * A list of allowed places. A missing list means no restriction, so taking the
 * list away or adding an entry gives more room; adding a first list does not.
 */
function places(
  out: LimitChange[],
  label: string,
  anyone: string,
  before: string[] | undefined,
  after: string[] | undefined,
): void {
  const was = before && before.length > 0 ? before : undefined;
  const now = after && after.length > 0 ? after : undefined;
  if (!was) return;
  if (!now) {
    out.push({
      label,
      from: was.join(', '),
      to: anyone,
      effect: `It could act on ${anyone.toLowerCase()} alone.`,
    });
    return;
  }
  const known = new Set(was.map((v) => v.toLowerCase()));
  const fresh = now.filter((v) => !known.has(v.toLowerCase()));
  if (fresh.length === 0) return;
  out.push({
    label,
    from: was.join(', '),
    to: now.join(', '),
    effect: `It could act on ${fresh.join(', ')} too.`,
  });
}

function describeMoney(m: NonNullable<LimitValues['money']>): string {
  const parts: string[] = [];
  if (m.perAction !== undefined) parts.push(`${formatMinor(m.perAction, m.currency)} each`);
  if (m.perDay !== undefined) parts.push(`${formatMinor(m.perDay, m.currency)} a day`);
  if (m.perMonth !== undefined) parts.push(`${formatMinor(m.perMonth, m.currency)} a month`);
  return parts.length > 0 ? parts.join(', ') : m.currency;
}

/** Same rule, ignoring key order. */
export function sameRule(a: LimitValues, b: LimitValues): boolean {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([x], [y]) => x.localeCompare(y))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}

/* -------------------------------- usage ----------------------------------- */

export interface UsageText {
  /** `12 of 20 today`, or null when the rule has no daily number. */
  today: string | null;
  month: string | null;
  /** 0 to 1 for the meter of the first line, or null. */
  ratio: number | null;
}

export function usageText(
  used: {
    today: number;
    month: number;
    money: { today: number; month: number } | null;
  },
  rule: LimitValues,
): UsageText {
  const today = rule.perDay !== undefined ? `${used.today} of ${rule.perDay} today` : null;
  let month: string | null = null;
  let monthRatio: number | null = null;
  if (rule.money?.perMonth !== undefined && used.money) {
    month = `${formatMinor(used.money.month, rule.money.currency)} of ${formatMinor(rule.money.perMonth, rule.money.currency)} this month`;
    monthRatio = ratioOf(used.money.month, rule.money.perMonth);
  } else if (rule.perMonth !== undefined) {
    month = `${used.month} of ${rule.perMonth} this month`;
    monthRatio = ratioOf(used.month, rule.perMonth);
  }
  const ratio = rule.perDay !== undefined ? ratioOf(used.today, rule.perDay) : monthRatio;
  return { today, month, ratio };
}

function ratioOf(used: number, limit: number): number {
  if (limit <= 0) return 1;
  return Math.min(1, Math.max(0, used / limit));
}

/**
 * The total over all experts always needs a count a day, a pause and a break.
 * The server refuses a total without them.
 */
export function checkTotal(values: LimitValues): Record<string, string> {
  const errors: Record<string, string> = {};
  const inRange = (n: number | undefined, min: number, max: number): boolean =>
    n !== undefined && n >= min && n <= max;
  if (!inRange(values.perDay, 0, 500)) errors['perDay'] = 'Enter how many a day, from 0 to 500.';
  if (!inRange(values.minSecondsBetween, 0, 3600)) {
    errors['minSecondsBetween'] = 'Enter the pause in seconds, from 0 to 3600.';
  }
  if (!inRange(values.breakAfter?.count, 1, 100)) {
    errors['breakCount'] = 'Enter how many in a row, from 1 to 100.';
  }
  if (!inRange(values.breakAfter?.minutes, 0, 240)) {
    errors['breakMinutes'] = 'Enter the minutes of rest, from 0 to 240.';
  }
  return errors;
}

/** Does a stricter suggestion of the expert apply, because the owner set no rule? */
export function suggestionApplies(view: Pick<LimitView, 'suggestion' | 'from'>): boolean {
  return view.suggestion !== null && view.from !== 'expert' && view.from !== 'all';
}

/** The rule that really holds now: the suggestion while it applies, else the rule. */
export function ruleInForce(view: Pick<LimitView, 'rule' | 'suggestion' | 'from'>): LimitValues {
  return suggestionApplies(view) && view.suggestion ? view.suggestion : view.rule;
}

/* ---------------------------- what a rule means ---------------------------- */

export interface DayPace {
  /** Actions left today; null without a daily number. */
  left: number | null;
  /** One cell per action of the day, when the day is small enough to draw. */
  cells: { used: boolean; restAfter: boolean }[] | null;
  /** The least time the actions left take without a stop of their own, in seconds. */
  leftSeconds: number | null;
  /** Rests among the actions left. */
  restsLeft: number;
  /** The least time a whole day takes, in seconds. */
  daySeconds: number | null;
}

function leastSeconds(
  from: number,
  to: number,
  pause: number,
  rest: { count: number; minutes: number } | undefined,
): {
  seconds: number;
  rests: number;
} {
  // Actions number `from + 1` to `to`; between two of them comes a pause, or a rest
  // after every `count` in a row.
  let seconds = 0;
  let rests = 0;
  for (let n = from + 1; n < to; n += 1) {
    if (rest && rest.count > 0 && n % rest.count === 0) {
      seconds += rest.minutes * 60;
      rests += 1;
    } else {
      seconds += pause;
    }
  }
  return { seconds, rests };
}

/**
 * What a rule means for today: what is left, and the least time it takes. It
 * counts only the rule's own pauses and rests; the work itself takes longer.
 */
export function dayPace(rule: LimitValues, usedToday: number): DayPace {
  const perDay = rule.perDay;
  if (perDay === undefined) {
    return { left: null, cells: null, leftSeconds: null, restsLeft: 0, daySeconds: null };
  }
  const pause = rule.minSecondsBetween ?? 0;
  const rest = rule.breakAfter;
  const used = Math.min(usedToday, perDay);
  const left = perDay - used;
  const ahead = leastSeconds(used, perDay, pause, rest);
  const whole = leastSeconds(0, perDay, pause, rest);
  const cells =
    perDay > 0 && perDay <= 60
      ? Array.from({ length: perDay }, (_, i) => ({
          used: i < used,
          restAfter:
            rest !== undefined && rest.count > 0 && (i + 1) % rest.count === 0 && i + 1 < perDay,
        }))
      : null;
  return {
    left,
    cells,
    leftSeconds: left === 0 ? 0 : ahead.seconds,
    restsLeft: ahead.rests,
    daySeconds: whole.seconds,
  };
}

/** A length of time in plain words: `45 seconds`, `29 minutes`, `2 hours 5 minutes`. */
export function durationWords(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const h = `${hours} hour${hours === 1 ? '' : 's'}`;
  return rest === 0 ? h : `${h} ${rest} minute${rest === 1 ? '' : 's'}`;
}
