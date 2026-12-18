import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ExpertField, LimitValues } from '@alter-ego/shared';
import { csvCell, toCsv } from './csv';
import { controlFor, initialDraft, toInput, withoutEmpty } from './fields';
import {
  checkTotal,
  dayPace,
  durationWords,
  limitDraft,
  limitValues,
  loosenings,
  ruleInForce,
  usageText,
} from './limits';
import { safeLink } from './links';
import { currencyDecimals, formatMinor, formatMinorAmount, parseMinor } from './money';
import {
  cellText,
  coverageText,
  filterRows,
  labelStep,
  niceScale,
  nextSort,
  shiftMonth,
  sortRows,
  tableCsv,
  unclearText,
} from './reports';
import { EXPERT_TABS, TAB_GROUPS, expertHash, parseExpertHash, shownGroups } from './route';

const root = resolve(__dirname, '../../../..');
function schema(path: string): ExpertField {
  return JSON.parse(readFileSync(resolve(root, path), 'utf8')) as ExpertField;
}
const SHOP = 'apps/api/test/fixtures/experts/shopping/content';
const buyInput = schema(`${SHOP}/tasks/buy.input.schema.json`);
const buyResult = schema(`${SHOP}/tasks/buy.result.schema.json`);
const applyInput = schema('experts/jobs/content/tasks/apply.input.schema.json');
const jobsSettings = schema('experts/jobs/content/settings.schema.json');
const sendInput = schema('experts/email/content/tasks/send.input.schema.json');
const searchResult = schema('experts/jobs/content/tasks/search.result.schema.json');
const shopSettings = schema(`${SHOP}/settings.schema.json`);

function prop(field: ExpertField, name: string): ExpertField {
  const found = field.properties?.[name];
  if (!found) throw new Error(`no field ${name}`);
  return found;
}

describe('choosing controls', () => {
  it('picks by type and view for the real task files', () => {
    expect(controlFor(prop(buyInput, 'product_url'))).toBe('link');
    expect(controlFor(prop(buyInput, 'quantity'))).toBe('number');
    expect(controlFor(prop(buyInput, 'highest_price'))).toBe('money');
    expect(controlFor(prop(buyResult, 'price'))).toBe('money');
    expect(controlFor(prop(sendInput, 'to'))).toBe('email');
    expect(controlFor(prop(sendInput, 'body'))).toBe('long_text');
    expect(controlFor(prop(applyInput, 'title'))).toBe('text');
    expect(controlFor(prop(applyInput, 'answers'))).toBe('table');
    expect(controlFor(prop(jobsSettings, 'work_model'))).toBe('choice');
    expect(controlFor(prop(jobsSettings, 'avoid'))).toBe('list');
    expect(controlFor(prop(jobsSettings, 'cv'))).toBe('document');
    expect(controlFor(prop(shopSettings, 'used'))).toBe('toggle');
    expect(controlFor(prop(searchResult, 'jobs'))).toBe('table');
    expect(controlFor({ type: 'string', format: 'date' })).toBe('date');
    expect(
      controlFor({
        type: 'array',
        view: 'cards',
        items: { type: 'object', properties: { a: { type: 'string' } } },
      }),
    ).toBe('cards');
  });

  it('never crashes on what it does not know', () => {
    const odd = { type: 'matrix' } as unknown as ExpertField;
    expect(controlFor(odd)).toBe('unsupported');
    expect(controlFor({ type: 'array' })).toBe('unsupported');
    expect(controlFor({ type: 'array', items: { type: 'array' } })).toBe('unsupported');
    expect(controlFor({ type: 'object' })).toBe('unsupported');
    expect(controlFor({ type: 'number', view: 'money' })).toBe('number');
  });
});

describe('form values in and out', () => {
  it('starts from defaults and turns money into minor units', () => {
    const draft = initialDraft(buyInput);
    expect(draft['quantity']).toBe('1');
    draft['product_url'] = 'https://shop.example/lamp';
    draft['highest_price'] = '29.80';
    const { value, errors } = toInput(buyInput, draft);
    expect(errors).toEqual({});
    expect(value).toEqual({
      product_url: 'https://shop.example/lamp',
      quantity: 1,
      highest_price: 2980,
    });
  });

  it('leaves empty optional fields out and reports unreadable numbers', () => {
    const draft = initialDraft(buyInput);
    draft['quantity'] = '';
    draft['highest_price'] = '1.234';
    const { value, errors } = toInput(buyInput, draft);
    expect(value).toEqual({});
    expect(errors['highest_price']).toMatch(/decimals/);
    draft['quantity'] = '1.5';
    expect(toInput(buyInput, draft).errors['quantity']).toBe('Enter a whole number.');
  });

  it('handles rows, lists and stored settings', () => {
    const draft = initialDraft(applyInput);
    draft['answers'] = [
      { question: 'Start date', answer: 'Soon' },
      { question: '', answer: '' },
    ];
    expect(toInput(applyInput, draft).value).toEqual({
      answers: [{ question: 'Start date', answer: 'Soon' }],
    });
    const settings = initialDraft(jobsSettings, { work_model: 'Remote', avoid: ['Example GmbH'] });
    expect(settings['work_model']).toBe('Remote');
    expect(toInput(jobsSettings, settings).value).toEqual({
      work_model: 'Remote',
      avoid: ['Example GmbH'],
    });
    expect(initialDraft(jobsSettings)['work_model']).toBe('Hybrid');
    expect(toInput(shopSettings, initialDraft(shopSettings)).value).toEqual({ used: false });
  });
});

describe('money', () => {
  it('uses the real number of decimals of the currency', () => {
    expect(currencyDecimals('EUR')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
    expect(currencyDecimals('BHD')).toBe(3);
    expect(currencyDecimals('not a code')).toBe(2);
    expect(formatMinor(2980, 'EUR')).toBe('29.80 EUR');
    expect(formatMinor(3000, 'EUR')).toBe('30 EUR');
    expect(formatMinor(5, 'EUR')).toBe('0.05 EUR');
    expect(formatMinor(500, 'JPY')).toBe('500 JPY');
    expect(formatMinor(1234, 'BHD')).toBe('1.234 BHD');
    expect(formatMinorAmount(-250, 'EUR')).toBe('-2.50');
  });

  it('parses without floating point error', () => {
    expect(parseMinor('29.80', 'EUR')).toEqual({ ok: true, minor: 2980 });
    expect(parseMinor('0,07', 'EUR')).toEqual({ ok: true, minor: 7 });
    expect(parseMinor('19.99', 'EUR')).toEqual({ ok: true, minor: 1999 });
    expect(parseMinor('1.1', 'EUR')).toEqual({ ok: true, minor: 110 });
    expect(parseMinor('500', 'JPY')).toEqual({ ok: true, minor: 500 });
    expect(parseMinor('5.5', 'JPY').ok).toBe(false);
    expect(parseMinor('1.234', 'EUR').ok).toBe(false);
    expect(parseMinor('abc', 'EUR').ok).toBe(false);
    expect(parseMinor('-3', 'EUR').ok).toBe(false);
    expect(parseMinor('99999999999999.99', 'EUR').ok).toBe(false);
  });
});

describe('links', () => {
  const sites = ['shop.example'];
  it('opens only https on the expert sites', () => {
    expect(safeLink('https://shop.example/lamp', sites)).toBe('https://shop.example/lamp');
    expect(safeLink('https://www.shop.example/a', sites)).not.toBeNull();
    expect(safeLink('http://shop.example/lamp', sites)).toBeNull();
    expect(safeLink('https://evil.example/', sites)).toBeNull();
    expect(safeLink('https://shop.example.evil.example/', sites)).toBeNull();
    expect(safeLink('https://user:pw@shop.example/', sites)).toBeNull();
    expect(safeLink('javascript:alert(1)', sites)).toBeNull();
    expect(safeLink('not a url', sites)).toBeNull();
    expect(safeLink(42, sites)).toBeNull();
  });
});

describe('csv', () => {
  it('guards formulas and quotes', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@home')).toBe("'@home");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['A', 'B'], [['x', 1]])).toBe('A,B\r\nx,1\r\n');
  });

  it('writes the rows as shown, with money formatted', () => {
    const columns = [
      { name: 'product', field: prop(buyResult, 'product') },
      { name: 'price', field: prop(buyResult, 'price') },
    ];
    expect(tableCsv(columns, [{ product: '=cmd', price: 2980 }])).toBe(
      "Product,Price\r\n'=cmd,29.80\r\n",
    );
  });
});

describe('tables', () => {
  const columns = [
    { name: 'product', field: prop(buyResult, 'product') },
    { name: 'price', field: prop(buyResult, 'price') },
  ];
  const rows = [
    { product: 'Lamp', price: 2980 },
    { product: 'Chair', price: 12000 },
    { product: 'Desk', price: null },
  ];
  it('sorts numbers as numbers and puts empty last', () => {
    const asc = sortRows(rows, columns, { column: 'price', direction: 'asc' }).map(
      (r) => r['product'],
    );
    expect(asc).toEqual(['Lamp', 'Chair', 'Desk']);
    const desc = sortRows(rows, columns, { column: 'price', direction: 'desc' }).map(
      (r) => r['product'],
    );
    expect(desc).toEqual(['Chair', 'Lamp', 'Desk']);
    expect(nextSort(null, 'price')).toEqual({ column: 'price', direction: 'asc' });
    expect(nextSort({ column: 'price', direction: 'desc' }, 'price')).toBeNull();
  });
  it('filters on the shown text', () => {
    expect(filterRows(rows, columns, '29.80')).toHaveLength(1);
    expect(filterRows(rows, columns, 'LAMP')).toHaveLength(1);
    expect(cellText(2980, prop(buyResult, 'price'))).toBe('29.80');
  });
});

describe('limits', () => {
  const pay: LimitValues = {
    mode: 'alone',
    money: { currency: 'EUR', perAction: 3000, perMonth: 10000 },
  };
  it('asks for a click only when more room is given', () => {
    expect(
      loosenings(pay, { ...pay, money: { currency: 'EUR', perAction: 5000, perMonth: 10000 } }),
    ).toHaveLength(1);
    expect(
      loosenings(pay, { ...pay, money: { currency: 'EUR', perAction: 1000, perMonth: 10000 } }),
    ).toEqual([]);
    expect(loosenings(pay, { ...pay, money: { currency: 'EUR', perAction: 3000 } })).toHaveLength(
      1,
    );
    expect(loosenings(pay, { mode: 'ask', money: pay.money })).toEqual([]);
    expect(loosenings({ mode: 'ask' }, { mode: 'alone' })[0]?.label).toBe('Mode');
    expect(loosenings({ mode: 'blocked' }, { mode: 'ask' })).toHaveLength(1);
  });
  it('compares counts, pauses, breaks and lists', () => {
    const base: LimitValues = {
      mode: 'alone',
      perDay: 10,
      minSecondsBetween: 60,
      breakAfter: { count: 10, minutes: 15 },
      recipients: ['a@example.org'],
    };
    expect(loosenings(base, { ...base, perDay: 11 })[0]?.to).toBe('11');
    expect(loosenings(base, { ...base, perDay: 5 })).toEqual([]);
    const noDay = { ...base };
    delete noDay.perDay;
    expect(loosenings(base, noDay)[0]?.to).toBe('No own limit');
    expect(loosenings({ mode: 'alone' }, { mode: 'alone', perDay: 3 })).toEqual([]);
    expect(loosenings(base, { ...base, minSecondsBetween: 30 })).toHaveLength(1);
    expect(loosenings(base, { ...base, breakAfter: { count: 10, minutes: 5 } })).toHaveLength(1);
    expect(
      loosenings(base, { ...base, recipients: ['a@example.org', 'b@example.org'] }),
    ).toHaveLength(1);
    expect(loosenings(base, { ...base, recipients: [] })).toHaveLength(1);
    expect(loosenings({ mode: 'ask' }, { mode: 'ask', perDay: 99 })).toEqual([]);
  });
  it('reads a draft back and keeps what the row does not offer', () => {
    const rule: LimitValues = { mode: 'alone', perDay: 5, perMonth: 50 };
    const draft = { ...limitDraft(rule), perDay: '7' };
    const out = limitValues(rule, draft, ['perDay']);
    expect(out).toEqual({ ok: true, values: { mode: 'alone', perDay: 7, perMonth: 50 } });
    expect(limitValues(rule, { ...draft, perDay: 'x' }, ['perDay']).ok).toBe(false);
    const money = limitValues(pay, { ...limitDraft(pay), moneyPerAction: '12.50' }, ['money']);
    expect(money).toEqual({
      ok: true,
      values: { mode: 'alone', money: { currency: 'EUR', perAction: 1250, perMonth: 10000 } },
    });
  });
  it('writes usage the way the owner reads it', () => {
    const used = { today: 12, month: 40, money: null };
    expect(usageText(used, { mode: 'alone', perDay: 20 }).today).toBe('12 of 20 today');
    expect(usageText(used, { mode: 'alone', perDay: 20 }).ratio).toBeCloseTo(0.6);
    expect(usageText({ today: 1, month: 1, money: { today: 2980, month: 2980 } }, pay).month).toBe(
      '29.80 EUR of 100 EUR this month',
    );
  });
});

describe('limits: lists, suggestions and the total', () => {
  it('treats a missing list as no restriction', () => {
    const base: LimitValues = {
      mode: 'alone',
      recipients: ['a@example.org'],
      sites: ['shop.example'],
    };
    const noRecipients = { ...base };
    delete noRecipients.recipients;
    const noSites = { ...base };
    delete noSites.sites;
    expect(loosenings(base, noRecipients)[0]?.to).toBe('Anyone');
    expect(loosenings(base, { ...base, recipients: [] })[0]?.to).toBe('Anyone');
    expect(loosenings(base, noSites)[0]?.to).toBe('Any website');
    // a first list is stricter than none
    expect(loosenings({ mode: 'alone' }, { mode: 'alone', recipients: ['a@example.org'] })).toEqual(
      [],
    );
    // an entry that only differs in case is not new
    expect(loosenings(base, { ...base, recipients: ['A@Example.org'] })).toEqual([]);
    expect(
      loosenings(base, { ...base, recipients: ['a@example.org', 'B@example.org'] }),
    ).toHaveLength(1);
    expect(loosenings(base, { ...base, recipients: ['b@example.org'] })).toHaveLength(1);
  });

  it('compares with the suggestion while it applies', () => {
    const view = {
      rule: { mode: 'alone' as const, perDay: 10 },
      suggestion: { mode: 'alone' as const, perDay: 5 },
      from: 'start' as const,
    };
    expect(ruleInForce(view)).toEqual({ mode: 'alone', perDay: 5 });
    // keeping the looser starting rule is a loosening against the suggestion
    expect(loosenings(ruleInForce(view), view.rule)).toHaveLength(1);
    expect(loosenings(ruleInForce(view), { mode: 'alone', perDay: 4 })).toEqual([]);
    // once the owner has a rule, the suggestion no longer counts
    expect(ruleInForce({ ...view, from: 'expert' })).toEqual(view.rule);
    expect(ruleInForce({ ...view, suggestion: null })).toEqual(view.rule);
  });

  it('needs a count, a pause and a break in the total', () => {
    const ok: LimitValues = {
      mode: 'alone',
      perDay: 20,
      minSecondsBetween: 60,
      breakAfter: { count: 10, minutes: 15 },
    };
    expect(checkTotal(ok)).toEqual({});
    expect(Object.keys(checkTotal({ mode: 'alone' })).sort()).toEqual([
      'breakCount',
      'breakMinutes',
      'minSecondsBetween',
      'perDay',
    ]);
    expect(checkTotal({ ...ok, perDay: 501 })['perDay']).toMatch(/0 to 500/);
    expect(checkTotal({ ...ok, minSecondsBetween: 3601 })['minSecondsBetween']).toMatch(/3600/);
    expect(checkTotal({ ...ok, breakAfter: { count: 0, minutes: 15 } })['breakCount']).toMatch(
      /1 to 100/,
    );
    expect(checkTotal({ ...ok, breakAfter: { count: 10, minutes: 241 } })['breakMinutes']).toMatch(
      /240/,
    );
    expect(checkTotal({ ...ok, perDay: 0 })).toEqual({});
  });
});

describe('report figures shown', () => {
  it('names the period, the entries and the unclear ones', () => {
    expect(coverageText({ entries: 18, month: '2026-12' })).toBe('18 entries in December 2026');
    expect(coverageText({ entries: 0, month: '2026-12' })).toBe('No entries in December 2026');
    expect(coverageText({ entries: 1, month: '2026-12' })).toBe('1 entry in December 2026');
    expect(unclearText(0)).toBeNull();
    expect(unclearText(2)).toMatch(/^2 outgoing actions/);
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
  it('draws round axes and fewer labels when crowded', () => {
    expect(niceScale(7).ticks).toEqual([0, 2, 4, 6, 8]);
    expect(niceScale(0).max).toBe(4);
    expect(niceScale(8000).ticks[niceScale(8000).ticks.length - 1]).toBe(8000);
    expect(labelStep(31, 300)).toBeGreaterThan(1);
    expect(labelStep(3, 600)).toBe(1);
  });
});

describe('route', () => {
  it('keeps expert and tab in the hash', () => {
    expect(parseExpertHash('#/experts/jobs/limits')).toEqual({ id: 'jobs', tab: 'limits' });
    expect(parseExpertHash('#/experts/jobs')).toEqual({ id: 'jobs', tab: 'start' });
    expect(parseExpertHash('#/experts/jobs/nonsense').tab).toBe('start');
    expect(parseExpertHash('#/experts')).toEqual({ id: null, tab: 'start' });
    expect(parseExpertHash('#/other').id).toBeNull();
    expect(expertHash('jobs', 'reports')).toBe('#/experts/jobs/reports');
    expect(expertHash(null)).toBe('#/experts');
  });
});

describe('withoutEmpty', () => {
  it('hides the messages of fields nobody has filled in yet', () => {
    const errors = {
      to: 'is not an address',
      subject: 'is required',
      'items[0].name': 'is required',
    };
    expect(withoutEmpty(errors, { to: 'ada', subject: '', items: [] })).toEqual({
      to: 'is not an address',
    });
  });
});

describe('shownGroups', () => {
  it('puts every tab into one of five groups', () => {
    const all = TAB_GROUPS.flatMap((g) => [...g.tabs]);
    expect([...all].sort()).toEqual([...EXPERT_TABS].sort());
    expect(TAB_GROUPS).toHaveLength(5);
  });

  it('leaves out groups the expert has nothing for and opens the group of the tab', () => {
    const { groups, open } = shownGroups(
      ['start', 'rules', 'limits', 'permissions', 'activity', 'file'],
      'limits',
    );
    expect(groups.map((g) => g.id)).toEqual(['work', 'rules', 'file']);
    expect(open?.id).toBe('rules');
    expect(open?.tabs).toEqual(['rules', 'limits', 'permissions']);
  });

  it('opens the first group for a tab the expert does not have', () => {
    expect(shownGroups(['rules', 'file'], 'start').open?.id).toBe('rules');
  });
});

describe('dayPace', () => {
  const rule: LimitValues = {
    mode: 'alone',
    perDay: 20,
    minSecondsBetween: 60,
    breakAfter: { count: 10, minutes: 15 },
  };

  it('counts what is left and the least time it takes', () => {
    const pace = dayPace(rule, 6);
    expect(pace.left).toBe(14);
    // Actions 7 to 20: 13 gaps, one of them the rest after the tenth.
    expect(pace.restsLeft).toBe(1);
    expect(pace.leftSeconds).toBe(12 * 60 + 15 * 60);
    expect(pace.daySeconds).toBe(18 * 60 + 15 * 60);
  });

  it('marks the used actions and the rests in the cells', () => {
    const cells = dayPace(rule, 6).cells ?? [];
    expect(cells).toHaveLength(20);
    expect(cells.filter((c) => c.used)).toHaveLength(6);
    expect(cells.findIndex((c) => c.restAfter)).toBe(9);
    // No rest after the last action of the day.
    expect(cells[19]?.restAfter).toBe(false);
  });

  it('says nothing about the day without a daily number', () => {
    expect(dayPace({ mode: 'alone' }, 3).left).toBeNull();
  });

  it('has nothing left once the day is used up', () => {
    expect(dayPace(rule, 25)).toMatchObject({ left: 0, leftSeconds: 0 });
  });
});

describe('durationWords', () => {
  it('reads like speech', () => {
    expect(durationWords(45)).toBe('45 seconds');
    expect(durationWords(27 * 60)).toBe('27 minutes');
    expect(durationWords(60 * 60)).toBe('1 hour');
    expect(durationWords(125 * 60)).toBe('2 hours 5 minutes');
  });
});
