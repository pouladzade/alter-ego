import type { ExpertField, ReportData } from '@alter-ego/shared';
import { controlFor, labelOf } from './fields';
import { formatMinor } from './money';
import { toCsv, type CsvCell } from './csv';

/* --------------------------------- months --------------------------------- */

export function currentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonth(month: string, by: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });
}

/* ------------------------------ report header ----------------------------- */

/** "18 entries in December 2026", also when there are none. */
export function coverageText(report: Pick<ReportData, 'entries' | 'month'>): string {
  const n = report.entries;
  const noun = n === 1 ? 'entry' : 'entries';
  return `${n === 0 ? 'No' : n} ${noun} in ${monthLabel(report.month)}`;
}

export function unclearText(unclear: number): string | null {
  if (unclear <= 0) return null;
  return unclear === 1
    ? '1 outgoing action has an unclear result and is not counted as done.'
    : `${unclear} outgoing actions have an unclear result and are not counted as done.`;
}

export function originText(origin: 'app' | 'expert'): string {
  return origin === 'app' ? 'Recorded by the app' : 'Reported by the expert';
}

/** A figure: money in its currency, other numbers with digit grouping. */
export function figureText(value: number, currency: string | null): string {
  if (currency) return formatMinor(value, currency);
  return Number.isInteger(value)
    ? value.toLocaleString('en-GB')
    : value.toLocaleString('en-GB', { maximumFractionDigits: 2 });
}

/* --------------------------------- charts --------------------------------- */

export interface Scale {
  max: number;
  ticks: number[];
}

/** A round top value and about five evenly spaced ticks from zero. */
export function niceScale(maxValue: number): Scale {
  const top = Math.max(maxValue, 0);
  if (top === 0) return { max: 4, ticks: [0, 1, 2, 3, 4] };
  const rough = top / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / power;
  const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
  const ticks: number[] = [];
  for (let v = 0; v < top + step; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { max: ticks[ticks.length - 1] ?? step, ticks };
}

/** Show every n-th label so they never overlap. */
export function labelStep(count: number, plotWidth: number, labelWidth = 64): number {
  const fit = Math.max(1, Math.floor(plotWidth / labelWidth));
  return Math.max(1, Math.ceil(count / fit));
}

/* --------------------------------- tables --------------------------------- */

export interface TableColumn {
  name: string;
  field: ExpertField;
}

export type Row = Record<string, unknown>;

/** The text of one cell, as shown and as written to a CSV file. */
export function cellText(value: unknown, field: ExpertField): string {
  if (value === null || value === undefined) return '';
  const kind = controlFor(field);
  if (kind === 'money' && typeof value === 'number') return formatMinor(value, field.currency);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (kind === 'date' && typeof value === 'string') return dateText(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value))
    return value.map((v) => cellText(v, field.items ?? { type: 'string' })).join(', ');
  return '';
}

export function dateText(value: string): string {
  const date = /^\d{4}-\d{2}-\d{2}/.test(value) ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function filterRows(
  rows: readonly Row[],
  columns: readonly TableColumn[],
  query: string,
): Row[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...rows];
  return rows.filter((row) =>
    columns.some((c) => cellText(row[c.name], c.field).toLowerCase().includes(needle)),
  );
}

export type SortState = { column: string; direction: 'asc' | 'desc' } | null;

export function sortRows(
  rows: readonly Row[],
  columns: readonly TableColumn[],
  sort: SortState,
): Row[] {
  if (!sort) return [...rows];
  const column = columns.find((c) => c.name === sort.column);
  if (!column) return [...rows];
  const sign = sort.direction === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const x = a.row[column.name];
      const y = b.row[column.name];
      const xe = x === null || x === undefined || x === '';
      const ye = y === null || y === undefined || y === '';
      if (xe || ye) return xe && ye ? a.index - b.index : xe ? 1 : -1; // empty last, either way
      const cmp =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : cellText(x, column.field).localeCompare(cellText(y, column.field), 'en', {
              numeric: true,
              sensitivity: 'base',
            });
      return cmp !== 0 ? sign * cmp : a.index - b.index;
    })
    .map((entry) => entry.row);
}

export function nextSort(current: SortState, column: string): SortState {
  if (!current || current.column !== column) return { column, direction: 'asc' };
  return current.direction === 'asc' ? { column, direction: 'desc' } : null;
}

/** The CSV of the rows as the owner sees them (filtered and sorted). */
export function tableCsv(columns: readonly TableColumn[], rows: readonly Row[]): string {
  return toCsv(
    columns.map((c) => labelOf(c.name, c.field)),
    rows.map((row): CsvCell[] =>
      columns.map((c) => {
        const value = row[c.name];
        return typeof value === 'number' && controlFor(c.field) !== 'money'
          ? value
          : cellText(value, c.field);
      }),
    ),
  );
}
