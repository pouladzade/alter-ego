import { describe, it, expect } from 'vitest';
import type { ExpertEffect, LimitRule } from '@alter-ego/shared';
import { expertEffectSchema } from '@alter-ego/shared';
import { evaluateLimits, NO_USAGE } from '../src/experts/limit-evaluator';
import type { Decision, Step, Suggestion, Usage } from '../src/experts/limit-evaluator';

const NOW = new Date('2026-12-17T12:00:00.000Z');
const ago = (seconds: number): Date => new Date(NOW.getTime() - seconds * 1000);

function used(partial: Partial<Usage> = {}): Usage {
  return { ...NO_USAGE, ...partial };
}

interface Case {
  step?: Partial<Step>;
  rules?: LimitRule[];
  suggestions?: Suggestion[];
  effect?: Partial<Record<ExpertEffect, Partial<Usage>>>;
  outgoing?: Partial<Usage>;
}

function run(effects: readonly ExpertEffect[], c: Case = {}) {
  const perEffect = Object.fromEntries(
    expertEffectSchema.options.map((e) => [e, used(c.effect?.[e])]),
  ) as Record<ExpertEffect, Usage>;
  return evaluateLimits({
    step: {
      expert: 'shop',
      effects,
      site: 'shop.example',
      recipients: [],
      amount: null,
      ...c.step,
    },
    rules: c.rules ?? [],
    suggestions: c.suggestions ?? [],
    usages: { effects: perEffect, outgoing: used(c.outgoing) },
    now: NOW,
  });
}

const rule = (
  expert: string,
  effect: LimitRule['effect'],
  values: Omit<LimitRule, 'expert' | 'effect'>,
): LimitRule => ({ expert, effect, ...values });

/** The rule every install starts with: one total over all outgoing actions. */
const TOTAL = rule('*', 'outgoing', { mode: 'alone', perDay: 20 });

describe('starting modes', () => {
  const table: [ExpertEffect[], Case, Decision][] = [
    [['observe'], {}, 'alone'],
    [['draft'], {}, 'alone'],
    [['local_write'], { step: { undo: true } }, 'alone'],
    [['local_write'], {}, 'ask'], // no undo
    [['local_exec'], { step: { sandbox: true } }, 'alone'],
    [['local_exec'], {}, 'ask'], // no sandbox
    [['local_privileged'], { step: { routineAllowed: true } }, 'ask'],
    [['publish'], { rules: [TOTAL] }, 'ask'],
    [['pay'], { rules: [TOTAL], step: { amount: { minor: 100, currency: 'EUR' } } }, 'ask'],
    [['delete'], {}, 'ask'],
    [['commit'], {}, 'refuse'],
    [['communicate'], { rules: [TOTAL] }, 'alone'],
    [['submit'], { rules: [TOTAL] }, 'alone'],
    [['communicate'], {}, 'ask'], // no count anywhere
    [[], {}, 'ask'], // nothing named
  ];
  it.each(table)('%j with %j is %s', (effects, c, expected) => {
    expect(run(effects, c).decision).toBe(expected);
  });
});

describe('owner rules', () => {
  const table: [string, ExpertEffect[], Case, Decision][] = [
    [
      'blocked stops it',
      ['communicate'],
      { rules: [TOTAL, rule('shop', 'communicate', { mode: 'blocked' })] },
      'refuse',
    ],
    [
      'ask asks',
      ['communicate'],
      { rules: [TOTAL, rule('shop', 'communicate', { mode: 'ask' })] },
      'ask',
    ],
    [
      'the rule for all is used',
      ['communicate'],
      { rules: [TOTAL, rule('*', 'communicate', { mode: 'ask' })] },
      'ask',
    ],
    [
      'the expert rule beats the rule for all',
      ['communicate'],
      {
        rules: [
          TOTAL,
          rule('*', 'communicate', { mode: 'blocked' }),
          rule('shop', 'communicate', { mode: 'alone' }),
        ],
      },
      'alone',
    ],
    [
      'another expert rule is ignored',
      ['communicate'],
      { rules: [TOTAL, rule('other', 'communicate', { mode: 'blocked' })] },
      'alone',
    ],
    [
      'commit is never alone',
      ['commit'],
      { rules: [rule('shop', 'commit', { mode: 'alone' })] },
      'ask',
    ],
    ['commit may ask', ['commit'], { rules: [rule('shop', 'commit', { mode: 'ask' })] }, 'ask'],
    [
      'commit may be blocked',
      ['commit'],
      { rules: [rule('shop', 'commit', { mode: 'blocked' })] },
      'refuse',
    ],
    [
      'delete alone by the owner rule',
      ['delete'],
      { rules: [rule('shop', 'delete', { mode: 'alone' })] },
      'alone',
    ],
    [
      'privileged alone needs a routine command',
      ['local_privileged'],
      { rules: [rule('shop', 'local_privileged', { mode: 'alone' })] },
      'ask',
    ],
    [
      'privileged alone with a routine command',
      ['local_privileged'],
      {
        rules: [rule('shop', 'local_privileged', { mode: 'alone' })],
        step: { routineAllowed: true },
      },
      'alone',
    ],
    [
      'observe can be blocked',
      ['observe'],
      { rules: [rule('shop', 'observe', { mode: 'blocked' })] },
      'refuse',
    ],
  ];
  it.each(table)('%s', (_name, effects, c, expected) => {
    expect(run(effects, c).decision).toBe(expected);
  });
});

describe('counts', () => {
  const own = (perDay?: number, perMonth?: number): LimitRule =>
    rule('shop', 'communicate', {
      mode: 'alone',
      ...(perDay === undefined ? {} : { perDay }),
      ...(perMonth === undefined ? {} : { perMonth }),
    });
  const table: [string, Case, Decision][] = [
    [
      'inside the daily count',
      { rules: [own(5)], effect: { communicate: { today: 4, month: 4 } } },
      'alone',
    ],
    [
      'daily count used up',
      { rules: [own(5)], effect: { communicate: { today: 5, month: 5 } } },
      'ask',
    ],
    [
      'monthly count used up',
      { rules: [own(5, 10)], effect: { communicate: { today: 0, month: 10 } } },
      'ask',
    ],
    ['a count of 0 allows nothing alone', { rules: [own(0)] }, 'ask'],
    ['an own count alone is a count', { rules: [own(5)] }, 'alone'],
    ['the total is used up', { rules: [TOTAL], outgoing: { today: 20, month: 20 } }, 'ask'],
    ['the total has room left', { rules: [TOTAL], outgoing: { today: 19, month: 19 } }, 'alone'],
    [
      'the strictest of own count and total wins',
      {
        rules: [TOTAL, own(3)],
        effect: { communicate: { today: 3, month: 3 } },
        outgoing: { today: 3, month: 3 },
      },
      'ask',
    ],
    [
      'a monthly total alone does not count as a daily count',
      { rules: [rule('*', 'outgoing', { mode: 'alone', perMonth: 100 })] },
      'ask',
    ],
    [
      'the total of another effect does not count here',
      { rules: [TOTAL], effect: { submit: { today: 50, month: 50 } } },
      'alone',
    ],
  ];
  it.each(table)('%s', (_name, c, expected) => {
    expect(run(['communicate'], c).decision).toBe(expected);
  });

  it('the total only applies to outgoing effects', () => {
    const blocked = rule('*', 'outgoing', { mode: 'blocked' });
    expect(run(['observe', 'draft'], { rules: [blocked] }).decision).toBe('alone');
    expect(run(['observe', 'submit'], { rules: [blocked] }).decision).toBe('refuse');
  });

  it('an outgoing rule of this expert applies too', () => {
    const strict = rule('shop', 'outgoing', { mode: 'alone', perDay: 1 });
    expect(
      run(['submit'], { rules: [TOTAL, strict], outgoing: { today: 1, month: 1 } }).decision,
    ).toBe('ask');
  });
});

describe('pace and break', () => {
  const pace = rule('*', 'outgoing', { mode: 'alone', perDay: 20, minSecondsBetween: 60 });
  it('waits until the pause is over, and says how long', () => {
    const verdict = run(['submit'], { rules: [pace], outgoing: { recent: [ago(20)] } });
    expect(verdict.decision).toBe('wait');
    expect(verdict.waitSeconds).toBe(40);
  });
  it('goes ahead once the pause is over', () => {
    expect(run(['submit'], { rules: [pace], outgoing: { recent: [ago(61)] } }).decision).toBe(
      'alone',
    );
  });
  it('takes a break after a run', () => {
    const rest = rule('*', 'outgoing', {
      mode: 'alone',
      perDay: 20,
      breakAfter: { count: 3, minutes: 15 },
    });
    const run3 = [ago(120), ago(180), ago(240)];
    const waiting = run(['submit'], { rules: [rest], outgoing: { recent: run3 } });
    expect(waiting.decision).toBe('wait');
    expect(waiting.waitSeconds).toBe(15 * 60 - 120);
    const rested = [ago(16 * 60), ago(17 * 60), ago(18 * 60)];
    expect(run(['submit'], { rules: [rest], outgoing: { recent: rested } }).decision).toBe('alone');
    // Two in a row is not yet a run.
    expect(
      run(['submit'], { rules: [rest], outgoing: { recent: [ago(120), ago(180)] } }).decision,
    ).toBe('alone');
    // A long gap ends a run.
    const gap = [ago(120), ago(180), ago(60 * 60)];
    expect(run(['submit'], { rules: [rest], outgoing: { recent: gap } }).decision).toBe('alone');
  });
  it('waiting beats asking, refusing beats waiting', () => {
    const askAfterWait = rule('shop', 'submit', { mode: 'ask' });
    expect(
      run(['submit'], { rules: [pace, askAfterWait], outgoing: { recent: [ago(5)] } }).decision,
    ).toBe('wait');
    const blocked = rule('shop', 'submit', { mode: 'blocked' });
    expect(
      run(['submit'], { rules: [pace, blocked], outgoing: { recent: [ago(5)] } }).decision,
    ).toBe('refuse');
  });
});

describe('money', () => {
  const eur = (minor: number) => ({ minor, currency: 'EUR' });
  const budget = (money: NonNullable<LimitRule['money']>): LimitRule =>
    rule('shop', 'pay', { mode: 'alone', money });
  const table: [string, Case, Decision][] = [
    [
      'inside the budget',
      {
        rules: [budget({ currency: 'EUR', perAction: 3000, perMonth: 10000 })],
        step: { amount: eur(2500) },
      },
      'alone',
    ],
    [
      'above the amount for one action',
      { rules: [budget({ currency: 'EUR', perAction: 3000 })], step: { amount: eur(3001) } },
      'ask',
    ],
    [
      'exactly the amount for one action',
      { rules: [budget({ currency: 'EUR', perAction: 3000 })], step: { amount: eur(3000) } },
      'alone',
    ],
    [
      'an unreadable amount',
      { rules: [budget({ currency: 'EUR', perAction: 3000 })], step: { amount: null } },
      'ask',
    ],
    [
      'another currency',
      {
        rules: [budget({ currency: 'EUR', perAction: 3000 })],
        step: { amount: { minor: 100, currency: 'USD' } },
      },
      'ask',
    ],
    [
      'over the monthly budget',
      {
        rules: [budget({ currency: 'EUR', perMonth: 10000 })],
        step: { amount: eur(2000) },
        effect: { pay: { month: 3, money: { EUR: { today: 0, month: 9000 } } } },
      },
      'ask',
    ],
    [
      'exactly the monthly budget',
      {
        rules: [budget({ currency: 'EUR', perMonth: 10000 })],
        step: { amount: eur(1000) },
        effect: { pay: { month: 3, money: { EUR: { today: 0, month: 9000 } } } },
      },
      'alone',
    ],
    [
      'over the daily budget',
      {
        rules: [budget({ currency: 'EUR', perDay: 5000 })],
        step: { amount: eur(2000) },
        effect: { pay: { today: 1, month: 1, money: { EUR: { today: 4000, month: 4000 } } } },
      },
      'ask',
    ],
    [
      'other currencies are never added',
      {
        rules: [budget({ currency: 'EUR', perMonth: 10000 })],
        step: { amount: eur(1000) },
        effect: { pay: { month: 9, money: { USD: { today: 0, month: 99999 } } } },
      },
      'alone',
    ],
    [
      'no budget set',
      { rules: [rule('shop', 'pay', { mode: 'alone' })], step: { amount: eur(100) } },
      'ask',
    ],
    [
      'a currency without amounts is no budget',
      { rules: [budget({ currency: 'EUR' })], step: { amount: eur(100) } },
      'ask',
    ],
    [
      'the daily total is a count, never a budget',
      { rules: [TOTAL, rule('shop', 'pay', { mode: 'alone' })], step: { amount: eur(100) } },
      'ask',
    ],
    [
      'a mode of ask beats a budget',
      {
        rules: [rule('shop', 'pay', { mode: 'ask', money: { currency: 'EUR', perAction: 9000 } })],
        step: { amount: eur(100) },
      },
      'ask',
    ],
  ];
  it.each(table)('%s', (_name, c, expected) => {
    expect(run(['observe', 'pay'], c).decision).toBe(expected);
  });
});

describe('sites and recipients', () => {
  const only = (values: Partial<LimitRule>): LimitRule =>
    rule('shop', 'communicate', { mode: 'alone', ...values });
  const table: [string, Case, Decision][] = [
    [
      'an allowed site',
      { rules: [TOTAL, only({ sites: ['mail.example'] })], step: { site: 'mail.example' } },
      'alone',
    ],
    [
      'the site is compared without case',
      { rules: [TOTAL, only({ sites: ['Mail.Example'] })], step: { site: 'mail.EXAMPLE' } },
      'alone',
    ],
    [
      'another site',
      { rules: [TOTAL, only({ sites: ['mail.example'] })], step: { site: 'other.example' } },
      'ask',
    ],
    [
      'an unknown site',
      { rules: [TOTAL, only({ sites: ['mail.example'] })], step: { site: null } },
      'ask',
    ],
    [
      'an allowed recipient',
      {
        rules: [TOTAL, only({ recipients: ['a@x.example'] })],
        step: { recipients: ['A@x.example'] },
      },
      'alone',
    ],
    [
      'another recipient',
      {
        rules: [TOTAL, only({ recipients: ['a@x.example'] })],
        step: { recipients: ['a@x.example', 'b@x.example'] },
      },
      'ask',
    ],
    [
      'an unknown recipient',
      { rules: [TOTAL, only({ recipients: ['a@x.example'] })], step: { recipients: null } },
      'ask',
    ],
    [
      'nobody to write to',
      { rules: [TOTAL, only({ recipients: ['a@x.example'] })], step: { recipients: [] } },
      'alone',
    ],
    [
      'no list means anyone',
      { rules: [TOTAL, only({})], step: { recipients: ['b@x.example'] } },
      'alone',
    ],
  ];
  it.each(table)('%s', (_name, c, expected) => {
    expect(run(['communicate'], c).decision).toBe(expected);
  });
});

describe('suggestions of the expert', () => {
  const suggest = (
    values: Omit<Suggestion, 'effect'>,
    effect: Suggestion['effect'] = 'communicate',
  ): Suggestion => ({
    effect,
    ...values,
  });
  const table: [string, Case, Decision][] = [
    [
      'a stricter count asks when used up',
      {
        rules: [TOTAL],
        suggestions: [suggest({ mode: 'alone', perDay: 2 })],
        effect: { communicate: { today: 2, month: 2 } },
      },
      'ask',
    ],
    [
      'a stricter count that is not used up',
      {
        rules: [TOTAL],
        suggestions: [suggest({ mode: 'alone', perDay: 2 })],
        effect: { communicate: { today: 1, month: 1 } },
      },
      'alone',
    ],
    [
      'a looser count changes nothing',
      {
        rules: [TOTAL],
        suggestions: [suggest({ mode: 'alone', perDay: 500 })],
        outgoing: { today: 20, month: 20 },
      },
      'ask',
    ],
    [
      'a looser mode changes nothing',
      {
        rules: [TOTAL],
        suggestions: [suggest({ mode: 'alone' }, 'publish')],
        step: { effects: ['publish'] },
      },
      'ask',
    ],
    ['a stricter mode asks', { rules: [TOTAL], suggestions: [suggest({ mode: 'ask' })] }, 'ask'],
    [
      'a suggested block refuses',
      { rules: [TOTAL], suggestions: [suggest({ mode: 'blocked' })] },
      'refuse',
    ],
    [
      'it cannot supply the count that alone needs',
      { suggestions: [suggest({ mode: 'alone', perDay: 10 })] },
      'ask',
    ],
    [
      'it is ignored once the owner set a rule',
      {
        rules: [TOTAL, rule('shop', 'communicate', { mode: 'alone', perDay: 100 })],
        suggestions: [suggest({ mode: 'ask' })],
      },
      'alone',
    ],
    [
      'it is ignored once the owner set a rule for all',
      {
        rules: [TOTAL, rule('*', 'communicate', { mode: 'alone' })],
        suggestions: [suggest({ mode: 'ask' })],
      },
      'alone',
    ],
    [
      'a suggestion for the total can only tighten',
      {
        rules: [],
        suggestions: [suggest({ mode: 'alone', perDay: 1 }, 'outgoing')],
        outgoing: { today: 1, month: 1 },
      },
      'ask',
    ],
  ];
  it.each(table)('%s', (_name, c, expected) => {
    expect(run(c.step?.effects ?? ['communicate'], c).decision).toBe(expected);
  });
});

describe('disclose', () => {
  const table: [string, Partial<Step>, Decision][] = [
    ['documents that may go', { documentsAllowed: true }, 'alone'],
    ['nothing known about the documents', {}, 'ask'],
    ['documents that may not go', { documentsAllowed: false }, 'ask'],
    ['a vault item without a pass', { documentsAllowed: true, vaultItems: 1 }, 'ask'],
    [
      'a vault item with a pass',
      { documentsAllowed: true, vaultItems: 1, taskPass: true },
      'alone',
    ],
  ];
  it.each(table)('%s', (_name, step, expected) => {
    expect(run(['disclose'], { rules: [TOTAL], step }).decision).toBe(expected);
  });
});

describe('a whole step', () => {
  it('uses the strictest answer of all effects', () => {
    const c = { rules: [TOTAL, rule('shop', 'disclose', { mode: 'blocked' })] };
    expect(
      run(['observe', 'submit', 'disclose'], { ...c, step: { documentsAllowed: true } }).decision,
    ).toBe('refuse');
  });
  it('lets an application go ahead alone when everything is in place', () => {
    const verdict = run(['observe', 'submit', 'disclose'], {
      rules: [TOTAL],
      step: { documentsAllowed: true },
    });
    expect(verdict.decision).toBe('alone');
  });
  it('gives a plain sentence for an answer that is not alone', () => {
    const verdict = run(['communicate'], { rules: [TOTAL], outgoing: { today: 20, month: 20 } });
    expect(verdict.sentence).toContain("today's limit of 20 is used up");
  });
});
