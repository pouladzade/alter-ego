import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import type { ExpertReport, LimitView, ReportBlockData } from '@alter-ego/shared';
import type { ActivityLedgerRow, ActivityResult } from '@alter-ego/storage';
import { loadExpertFolder } from '../src/experts/expert-loader';
import type { LoadedExpert } from '../src/experts/expert-loader';
import { buildReport, standardReport } from '../src/experts/reports';
import { formatMinor } from '../src/experts/money';

const loaded = loadExpertFolder(join(__dirname, 'fixtures/experts/shopping'));
if (!loaded.ok) throw new Error('fixture must load');
const expert: LoadedExpert = loaded.expert;

function row(
  id: string,
  createdAt: string,
  state: ActivityLedgerRow['state'],
  amountMinor: number | null,
  currency: string | null,
): ActivityLedgerRow {
  return {
    id,
    taskId: `t-${id}`,
    kind: 'linkedin_apply',
    expert: null,
    task: null,
    target: `thing:${id}`,
    state,
    createdAt,
    amountMinor,
    currency,
  };
}

/** Hand-counted: December has three confirmed rows (2 EUR, 1 USD), one unclear, one failed. */
const LEDGER: ActivityLedgerRow[] = [
  row('l0', '2026-06-30T23:59:59.000Z', 'confirmed', 7777, 'EUR'), // before the six months
  row('l1', '2026-11-10T10:00:00.000Z', 'confirmed', 5000, 'EUR'),
  row('l2', '2026-12-02T10:00:00.000Z', 'confirmed', 2500, 'EUR'),
  row('l3', '2026-12-02T11:00:00.000Z', 'confirmed', 1500, 'EUR'),
  row('l4', '2026-12-15T10:00:00.000Z', 'confirmed', 4000, 'USD'),
  row('l5', '2026-12-20T10:00:00.000Z', 'unknown', 9900, 'EUR'),
  row('l6', '2026-12-21T10:00:00.000Z', 'failed', 100, 'EUR'),
];

function result(
  taskId: string,
  kind: ActivityResult['kind'],
  at: string,
  data: Record<string, unknown>,
): ActivityResult {
  return { taskId, kind, expert: null, task: null, finishedAt: at, result: data };
}
const RESULTS: ActivityResult[] = [
  result('r1', 'linkedin_apply', '2026-12-02T10:05:00.000Z', {
    product: 'Kettle',
    price: 2500,
    order_number: 'A1',
  }),
  result('r2', 'linkedin_apply', '2026-12-02T11:05:00.000Z', {
    product: 'Mug',
    price: 1500,
    order_number: 'B2',
  }),
  result('r3', 'linkedin_apply', '2026-11-10T10:05:00.000Z', {
    product: 'Lamp',
    price: 5000,
    order_number: 'C3',
  }),
  result('r4', 'linkedin_search', '2026-12-03T10:00:00.000Z', {
    product: 'Pan',
    price: 3000,
    link: 'https://shop.example/p/1',
    reason: 'cheap',
  }),
  result('r5', 'linkedin_search', '2026-12-04T10:00:00.000Z', {
    product: 'Pot',
    price: 4500,
    link: 'http://evil.example/x',
    reason: 'big',
  }),
];

const limit = (effect: string): LimitView =>
  ({
    effect,
    label: effect,
    rule: { mode: 'ask' },
    from: 'start',
    suggestion: null,
    controls: [],
    used: { today: 0, month: 0, money: null },
    sentence: 'x',
  }) as LimitView;

function build(report: ExpertReport, month = '2026-12') {
  return buildReport({
    expert,
    report,
    month,
    ledger: LEDGER.filter((r) => r.createdAt >= '2026-07-01'),
    results: RESULTS,
    taskOf: ({ kind }) => (kind === 'linkedin_apply' ? 'buy' : 'compare'),
    limit: (effect) => limit(effect),
  });
}

function only<T extends ReportBlockData['type']>(blocks: ReportBlockData[], type: T) {
  return blocks.filter((b): b is Extract<ReportBlockData, { type: T }> => b.type === type);
}

describe('the spending report of the shopping fixture', () => {
  const report = expert.reports[0] as ExpertReport;
  const data = build(report);

  it('names the period and counts the entries it covers', () => {
    expect(data.month).toBe('2026-12');
    // 3 confirmed ledger rows + 2 buy results + 2 compare results in December.
    expect(data.entries).toBe(7);
  });

  it('reports the unclear action apart, and does not count it', () => {
    expect(data.unclear).toBe(1);
  });

  it('adds money per currency and never across currencies', () => {
    const numbers = only(data.blocks, 'number');
    expect(numbers.map((n) => [n.label, n.value, n.currency, n.origin])).toEqual([
      ['Spent (EUR)', 4000, 'EUR', 'app'],
      ['Spent (USD)', 4000, 'USD', 'app'],
    ]);
  });

  it('draws the last six months per currency', () => {
    const charts = only(data.blocks, 'chart');
    expect(charts).toHaveLength(2);
    const eur = charts.find((c) => c.currency === 'EUR');
    expect(eur?.points.map((p) => [p.key, p.value])).toEqual([
      ['2026-07', 0],
      ['2026-08', 0],
      ['2026-09', 0],
      ['2026-10', 0],
      ['2026-11', 5000],
      ['2026-12', 4000],
    ]);
    expect(charts.find((c) => c.currency === 'USD')?.points.at(-1)?.value).toBe(4000);
  });

  it('lists results as a table with the columns of the result schema', () => {
    const [table] = only(data.blocks, 'table');
    expect(table?.origin).toBe('expert');
    expect(table?.columns.map((c) => c.name)).toEqual(['product', 'price', 'order_number']);
    expect(table?.rows.map((r) => r['order_number'])).toEqual(['B2', 'A1']);
  });

  it('shows cards, and a link only when it is https on one of the expert’s sites', () => {
    const [cards] = only(data.blocks, 'cards');
    expect(cards?.items.map((i) => [i.heading, i.link])).toEqual([
      ['Pot', null],
      ['Pan', 'https://shop.example/p/1'],
    ]);
    expect(cards?.items[1]?.details).toEqual([
      { label: 'Price', value: '30.00' },
      { label: 'Why', value: 'cheap' },
    ]);
  });

  it('passes the limit block through', () => {
    expect(only(data.blocks, 'limit')[0]?.limit.effect).toBe('pay');
  });
});

describe('numbers and charts', () => {
  const base = { period: 'month' as const, id: 'r', title: 'R' };
  const resultNumber = (field: 'sum' | 'average' | 'smallest' | 'largest') =>
    build({
      ...base,
      blocks: [{ type: 'number', label: 'N', source: 'results', task: 'buy', [field]: 'price' }],
    }).blocks;

  it.each([
    ['sum', 4000],
    ['average', 2000],
    ['smallest', 1500],
    ['largest', 2500],
  ] as const)('the %s of the prices of December', (field, value) => {
    expect(only(resultNumber(field), 'number')[0]?.value).toBe(value);
  });

  it('counts entries when there is no field, and says zero when there are none', () => {
    const count = (month: string, task: string) =>
      only(
        build({ ...base, blocks: [{ type: 'number', label: 'N', source: 'ledger', task }] }, month)
          .blocks,
        'number',
      )[0]?.value;
    expect(count('2026-12', 'buy')).toBe(3);
    expect(count('2026-11', 'buy')).toBe(1);
    expect(count('2026-10', 'buy')).toBe(0);
    expect(count('2026-12', 'compare')).toBe(0);
    const empty = build(
      { ...base, blocks: [{ type: 'number', label: 'N', source: 'ledger' }] },
      '2026-10',
    );
    expect(empty.entries).toBe(0);
  });

  it('draws days and weeks of the month', () => {
    const chart = (by: 'day' | 'week') =>
      only(
        build({ ...base, blocks: [{ type: 'chart', kind: 'bar', source: 'ledger', by }] }).blocks,
        'chart',
      )[0]?.points ?? [];
    const days = chart('day');
    expect(days).toHaveLength(31);
    expect(days.filter((p) => p.value > 0).map((p) => [p.key, p.value])).toEqual([
      ['2026-12-02', 2],
      ['2026-12-15', 1],
    ]);
    const weeks = chart('week');
    expect(weeks.map((p) => p.key)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
    expect(weeks.map((p) => p.value)).toEqual([2, 0, 1, 0, 0]);
  });

  it('groups by a choice field of the result', () => {
    const report: ExpertReport = {
      ...base,
      blocks: [{ type: 'chart', kind: 'bar', source: 'results', task: 'compare', by: 'reason' }],
    };
    // `reason` is plain text in the fixture, so it groups by what each result says.
    const points = only(build(report).blocks, 'chart')[0]?.points ?? [];
    expect(points.map((p) => [p.key, p.value])).toEqual([
      ['cheap', 1],
      ['big', 1],
    ]);
  });
});

describe('the standard report', () => {
  it('is built for an expert without report files, and counts only confirmed rows', () => {
    const data = build(standardReport(expert));
    const numbers = only(data.blocks, 'number');
    expect(numbers.map((n) => [n.label, n.value])).toEqual([
      ['Actions confirmed', 3],
      ['Money spent (EUR)', 4000],
      ['Money spent (USD)', 4000],
      ['Tasks finished', 4],
    ]);
    expect(data.unclear).toBe(1);
  });
});

describe('money text', () => {
  it.each([
    [3000, 'EUR', '30.00 EUR'],
    [5, 'EUR', '0.05 EUR'],
    [1234, 'JPY', '1234 JPY'],
    [100, null, '1.00'],
  ])('formats %i %s', (minor, currency, text) => {
    expect(formatMinor(minor, currency)).toBe(text);
  });
});
