import { useId, useMemo, useState, type JSX } from 'react';
import { controlFor, labelOf } from './fields';
import { Icon } from '../components/Icon';
import {
  cellText,
  filterRows,
  nextSort,
  sortRows,
  tableCsv,
  type Row,
  type SortState,
  type TableColumn,
} from './reports';
import { safeLink } from './links';
import { useSites } from './sites';

const PAGE = 10;

/** One value of a table, as text or, for an allowed address, as a link. */
export function Cell(props: { value: unknown; column: TableColumn }): JSX.Element {
  const sites = useSites();
  const { value, column } = props;
  const text = cellText(value, column.field);
  if (text === '') return <span className="muted">None</span>;
  if (controlFor(column.field) === 'link') {
    const href = safeLink(value, sites);
    if (href) {
      return (
        <a className="link" href={href} target="_blank" rel="noreferrer">
          {text}
        </a>
      );
    }
  }
  return <>{text}</>;
}

function download(name: string, csv: string): void {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** A table that sorts, filters and downloads. Small tables skip the tools. */
export function DataTable(props: {
  columns: TableColumn[];
  rows: Row[];
  /** Used for the file name and the accessible name. */
  title: string;
  tools?: boolean;
}): JSX.Element {
  const { columns, rows, title } = props;
  const [sort, setSort] = useState<SortState>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const filterId = useId();
  const visible = useMemo(
    () => sortRows(filterRows(rows, columns, query), columns, sort),
    [rows, columns, query, sort],
  );
  const tools = props.tools ?? rows.length > 5;

  if (rows.length === 0) return <p className="empty">Nothing here yet.</p>;

  return (
    <div className="xp-table">
      {tools ? (
        <div className="xp-tools">
          <label className="sr-only" htmlFor={filterId}>
            Filter {title}
          </label>
          <input
            id={filterId}
            type="search"
            placeholder="Filter"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => download(`${slug(title)}.csv`, tableCsv(columns, visible))}
          >
            <Icon name="download" size="sm" />
            CSV
          </button>
        </div>
      ) : null}
      <table className="xp-grid stacked" aria-label={title}>
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.column === c.name ? sort : null;
              return (
                <th
                  key={c.name}
                  scope="col"
                  aria-sort={
                    active ? (active.direction === 'asc' ? 'ascending' : 'descending') : undefined
                  }
                >
                  {tools ? (
                    <button type="button" onClick={() => setSort(nextSort(sort, c.name))}>
                      {labelOf(c.name, c.field)}
                      <span aria-hidden="true">
                        {active ? (active.direction === 'asc' ? ' ▲' : ' ▼') : ''}
                      </span>
                    </button>
                  ) : (
                    labelOf(c.name, c.field)
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {visible.slice(0, shown).map((row, index) => (
            <tr key={index}>
              {columns.map((c) => (
                <td key={c.name} data-label={labelOf(c.name, c.field)}>
                  <Cell value={row[c.name]} column={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {visible.length === 0 ? <p className="notice">Nothing matches the filter.</p> : null}
      <div className="xp-more">
        <span className="notice" role="status">
          Showing {Math.min(shown, visible.length)} of {visible.length}
        </span>
        {shown < visible.length ? (
          <button type="button" className="btn quiet" onClick={() => setShown(shown + PAGE)}>
            Show more
          </button>
        ) : null}
      </div>
    </div>
  );
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'table'
  );
}
