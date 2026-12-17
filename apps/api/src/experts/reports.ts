import type {
  ExpertField,
  ExpertReport,
  LimitView,
  ReportBlockData,
  ReportData,
  ReportValue,
} from '@alter-ego/shared';
import type { ActivityLedgerRow, ActivityResult } from '@alter-ego/storage';
import type { LEDGER_COLUMNS } from './expert-loader';
import type { LoadedExpert } from './expert-loader';
import { formatMinor } from './money';

/*
 * Reports are computed here, from ledger rows and task results of one expert.
 * No model writes a number. A ledger block counts confirmed rows only; the
 * unclear ones are reported apart. Money in different currencies is never added.
 */

export interface ReportInput {
  expert: LoadedExpert;
  report: ExpertReport;
  /** `YYYY-MM`, in UTC. */
  month: string;
  /** This expert's ledger rows and results, at least the six months up to `month`. */
  ledger: readonly ActivityLedgerRow[];
  results: readonly ActivityResult[];
  /** The task of the expert a row belongs to, or null. */
  taskOf: (row: Pick<ActivityLedgerRow, 'kind' | 'expert' | 'task'>) => string | null;
  limit: (effect: Extract<ReportBlockLimit, string>) => LimitView;
}

type ReportBlockLimit = Extract<ExpertReport['blocks'][number], { type: 'limit' }>['effect'];

/** One thing a block counts: a confirmed ledger row or a successful result. */
interface Item {
  id: string;
  at: string;
  task: string | null;
  value: (name: string) => ReportValue | undefined;
  currencyOf: (name: string) => string | null;
}

const LEDGER_FIELDS: Record<(typeof LEDGER_COLUMNS)[number], ExpertField> = {
  at: { type: 'string', title: 'When' },
  task: { type: 'string', title: 'Task' },
  target: { type: 'string', title: 'What' },
  state: { type: 'string', title: 'State' },
  amount: { type: 'integer', title: 'Amount', view: 'money' },
  currency: { type: 'string', title: 'Currency' },
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (text: string): boolean => MONTH.test(text);

export function monthStart(month: string): Date {
  return new Date(`${month}-01T00:00:00.000Z`);
}

export function addMonths(month: string, delta: number): string {
  const start = monthStart(month);
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + delta, 1))
    .toISOString()
    .slice(0, 7);
}

/** `[from, to)` as ISO strings for the six months up to and including `month`. */
export function reportRange(month: string): { from: string; to: string } {
  return {
    from: monthStart(addMonths(month, -5)).toISOString(),
    to: monthStart(addMonths(month, 1)).toISOString(),
  };
}

function mondayOf(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  const back = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

function daysOf(month: string): string[] {
  const days: string[] = [];
  const end = monthStart(addMonths(month, 1)).getTime();
  for (let t = monthStart(month).getTime(); t < end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

function bucketKeys(by: string, month: string, items: Item[], choices: string[]): string[] {
  if (by === 'day') {
    return daysOf(month);
  }
  if (by === 'week') {
    return [...new Set(daysOf(month).map(mondayOf))];
  }
  if (by === 'month') {
    return [-5, -4, -3, -2, -1, 0].map((d) => addMonths(month, d));
  }
  const seen = new Set(choices);
  for (const item of items) {
    const value = item.value(by);
    if (typeof value === 'string') {
      seen.add(value);
    }
  }
  return [...seen];
}

function bucketOf(by: string, item: Item): string | null {
  const day = item.at.slice(0, 10);
  if (by === 'day') return day;
  if (by === 'week') return mondayOf(day);
  if (by === 'month') return item.at.slice(0, 7);
  const value = item.value(by);
  return typeof value === 'string' ? value : null;
}

function number(value: ReportValue | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

type Aggregate = 'sum' | 'average' | 'smallest' | 'largest';

function aggregateOf(block: {
  sum?: string | undefined;
  average?: string | undefined;
  smallest?: string | undefined;
  largest?: string | undefined;
}): { how: Aggregate; field: string } | null {
  for (const how of ['sum', 'average', 'smallest', 'largest'] as const) {
    const field = block[how];
    if (field !== undefined) {
      return { how, field };
    }
  }
  return null;
}

function combine(how: Aggregate, values: number[]): number {
  if (values.length === 0) return 0;
  const sum = values.reduce((a, b) => a + b, 0);
  switch (how) {
    case 'sum':
      return sum;
    case 'average':
      return Math.round((sum / values.length) * 100) / 100;
    case 'smallest':
      return Math.min(...values);
    case 'largest':
      return Math.max(...values);
  }
}

/** Items grouped by currency; only items with a number take part. */
function byCurrency(items: Item[], field: string): { currency: string | null; items: Item[] }[] {
  const groups = new Map<string | null, Item[]>();
  for (const item of items) {
    if (number(item.value(field)) === null) continue;
    const currency = item.currencyOf(field);
    groups.set(currency, [...(groups.get(currency) ?? []), item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a ?? '').localeCompare(b ?? ''))
    .map(([currency, list]) => ({ currency, items: list }));
}

const text = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
};

export function buildReport(input: ReportInput): ReportData {
  const { expert, report, month } = input;
  const monthFrom = monthStart(month).toISOString();
  const monthTo = monthStart(addMonths(month, 1)).toISOString();
  const inMonth = (at: string): boolean => at >= monthFrom && at < monthTo;
  const counted = new Set<string>();

  const ledgerItems = (task: string | undefined): Item[] =>
    input.ledger
      .filter((row) => row.state === 'confirmed')
      .map((row): Item => {
        const taskId = input.taskOf(row);
        const fields: Record<string, ReportValue> = {
          at: row.createdAt,
          task: taskId,
          target: row.target,
          state: row.state,
          amount: row.amountMinor,
          currency: row.currency,
        };
        return {
          id: `L${row.id}`,
          at: row.createdAt,
          task: taskId,
          value: (name) => fields[name],
          currencyOf: () => row.currency,
        };
      })
      .filter((item) => task === undefined || item.task === task);

  const resultItems = (task: string | undefined): Item[] =>
    input.results
      .map((entry): Item => {
        const taskId = input.taskOf(entry);
        const schema = taskId ? expert.schemas[taskId]?.result.properties : undefined;
        return {
          id: `T${entry.taskId}`,
          at: entry.finishedAt,
          task: taskId,
          value: (name) => {
            const v: unknown = entry.result[name];
            return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
              ? v
              : undefined;
          },
          currencyOf: (name) => {
            const fixed = schema?.[name]?.currency;
            const sibling = entry.result['currency'];
            return (
              fixed ?? (typeof sibling === 'string' && /^[A-Z]{3}$/.test(sibling) ? sibling : null)
            );
          },
        };
      })
      .filter((item) => task === undefined || item.task === task);

  const itemsFor = (source: 'ledger' | 'results', task: string | undefined): Item[] =>
    source === 'ledger' ? ledgerItems(task) : resultItems(task);
  /** Marks the entries of this month that a block reads. */
  const use = (items: Item[]): Item[] => {
    for (const item of items) {
      if (inMonth(item.at)) counted.add(item.id);
    }
    return items;
  };

  const fieldOf = (task: string | undefined, name: string): ExpertField | null => {
    for (const id of task ? [task] : Object.keys(expert.schemas)) {
      const field = expert.schemas[id]?.result.properties?.[name];
      if (field) return field;
    }
    return null;
  };
  const originOf = (source: 'ledger' | 'results'): 'app' | 'expert' =>
    source === 'ledger' ? 'app' : 'expert';
  const sites = new Set(expert.manifest.sites);
  const safeLink = (value: ReportValue | undefined): string | null => {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && sites.has(url.hostname) ? url.href : null;
    } catch {
      return null;
    }
  };

  const blocks: ReportBlockData[] = [];
  for (const block of report.blocks) {
    switch (block.type) {
      case 'text':
        blocks.push({ type: 'text', text: block.text });
        break;
      case 'limit':
        blocks.push({ type: 'limit', limit: input.limit(block.effect) });
        break;
      case 'number': {
        const items = use(itemsFor(block.source, block.task).filter((i) => inMonth(i.at)));
        const aggregate = aggregateOf(block);
        const origin = originOf(block.source);
        if (aggregate === null) {
          blocks.push({
            type: 'number',
            label: block.label,
            value: items.length,
            currency: null,
            origin,
          });
          break;
        }
        const groups = byCurrency(items, aggregate.field);
        if (groups.length === 0) {
          blocks.push({ type: 'number', label: block.label, value: 0, currency: null, origin });
        }
        for (const group of groups) {
          const values = group.items.map((i) => number(i.value(aggregate.field)) ?? 0);
          blocks.push({
            type: 'number',
            label:
              groups.length > 1
                ? `${block.label} (${group.currency ?? 'no currency'})`
                : block.label,
            value: combine(aggregate.how, values),
            currency: group.currency,
            origin,
          });
        }
        break;
      }
      case 'chart': {
        const range = block.by === 'month';
        const all = itemsFor(block.source, block.task).filter((i) => range || inMonth(i.at));
        use(all);
        const choices = fieldOf(block.task, block.by)?.enum ?? [];
        const keys = bucketKeys(block.by, month, all, choices);
        const origin = originOf(block.source);
        const groups: { currency: string | null; items: Item[] }[] = block.sum
          ? byCurrency(all, block.sum)
          : [{ currency: null, items: all }];
        if (groups.length === 0) {
          groups.push({ currency: null, items: [] });
        }
        for (const group of groups) {
          const points = keys.map((key) => {
            const inBucket = group.items.filter((i) => bucketOf(block.by, i) === key);
            const value = block.sum
              ? combine(
                  'sum',
                  inBucket.map((i) => number(i.value(block.sum ?? '')) ?? 0),
                )
              : inBucket.length;
            return { key, label: block.by === 'week' ? `Week of ${key}` : key, value };
          });
          const suffix = groups.length > 1 ? ` (${group.currency ?? 'no currency'})` : '';
          blocks.push({
            type: 'chart',
            kind: block.kind,
            title: block.title ? `${block.title}${suffix}` : null,
            currency: group.currency,
            origin,
            points,
          });
        }
        break;
      }
      case 'table': {
        const items = use(itemsFor(block.source, block.task).filter((i) => inMonth(i.at)));
        const columns = block.columns.map((name) => ({
          name,
          field:
            block.source === 'ledger'
              ? (LEDGER_FIELDS[name as (typeof LEDGER_COLUMNS)[number]] ?? {
                  type: 'string' as const,
                })
              : (fieldOf(block.task, name) ?? { type: 'string' as const }),
        }));
        const rows = [...items]
          .reverse()
          .slice(0, 500)
          .map((item) => {
            const raw =
              block.source === 'results'
                ? input.results.find((r) => `T${r.taskId}` === item.id)?.result
                : undefined;
            const row: Record<string, unknown> = {};
            for (const name of block.columns) {
              row[name] = raw ? (raw[name] ?? null) : (item.value(name) ?? null);
            }
            return row;
          });
        blocks.push({
          type: 'table',
          title: block.title ?? null,
          origin: originOf(block.source),
          columns,
          rows,
        });
        break;
      }
      case 'cards': {
        const items = use(resultItems(block.task).filter((i) => inMonth(i.at)));
        blocks.push({
          type: 'cards',
          title: block.title ?? null,
          items: [...items]
            .reverse()
            .slice(0, 200)
            .map((item) => ({
              heading: text(item.value(block.heading)),
              details: block.details.map((name) => {
                const field = fieldOf(block.task, name);
                const value = item.value(name);
                const shown =
                  field?.view === 'money' && typeof value === 'number'
                    ? formatMinor(value, item.currencyOf(name))
                    : text(value);
                return { label: field?.title ?? name, value: shown };
              }),
              link: block.link ? safeLink(item.value(block.link)) : null,
            })),
        });
        break;
      }
    }
  }

  const unclear = input.ledger.filter(
    (row) => row.state === 'unknown' && inMonth(row.createdAt),
  ).length;
  return {
    id: report.id,
    title: report.title,
    month,
    entries: counted.size,
    unclear,
    blocks,
  };
}

/** The report of an expert without report files: counts, outcomes and money per month. */
export function standardReport(expert: LoadedExpert): ExpertReport {
  const effects = expert.manifest.tasks.flatMap((t) => t.effects);
  const spends = effects.includes('pay');
  return {
    id: 'standard',
    title: 'Overview',
    period: 'month',
    blocks: [
      { type: 'number', label: 'Actions confirmed', source: 'ledger' },
      ...(spends
        ? [
            {
              type: 'number' as const,
              label: 'Money spent',
              source: 'ledger' as const,
              sum: 'amount',
            },
          ]
        : []),
      { type: 'chart', kind: 'bar', title: 'Actions per month', source: 'ledger', by: 'month' },
      { type: 'number', label: 'Tasks finished', source: 'results' },
    ],
  };
}
