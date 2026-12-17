import type { JSX } from 'react';
import type { ExpertField } from '@alter-ego/shared';
import { Cell, DataTable } from './DataTable';
import { UNSUPPORTED_TEXT } from './controls';
import { controlFor, labelOf } from './fields';
import { cellText, type TableColumn } from './reports';
import { safeLink } from './links';
import { useSites } from './sites';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The columns of an array of objects, in the order of the schema. */
export function columnsOf(item: ExpertField): TableColumn[] {
  return Object.entries(item.properties ?? {})
    .filter(([, field]) => {
      const kind = controlFor(field, 2);
      return kind !== 'unsupported' && kind !== 'group' && kind !== 'table' && kind !== 'cards';
    })
    .map(([name, field]) => ({ name, field }));
}

/** Draws a value the way its schema says. Values are untrusted: all text stays text. */
export function ValueView(props: {
  field: ExpertField;
  value: unknown;
  name?: string;
  depth?: number;
}): JSX.Element | null {
  const { field, value, name = 'value', depth = 0 } = props;
  const sites = useSites();
  if (value === undefined || value === null || value === '') {
    return <span className="muted">None</span>;
  }
  const kind = controlFor(field, depth);
  switch (kind) {
    case 'unsupported':
      return <p className="notice">{UNSUPPORTED_TEXT}</p>;
    case 'link': {
      const href = safeLink(value, sites);
      const text = cellText(value, field);
      return href ? (
        <a className="link" href={href} target="_blank" rel="noreferrer">
          {text}
        </a>
      ) : (
        <span className="xp-plain">{text}</span>
      );
    }
    case 'long_text':
      return <p className="xp-plain xp-pre">{cellText(value, field)}</p>;
    case 'list': {
      if (!Array.isArray(value)) return <span className="xp-plain">{cellText(value, field)}</span>;
      return (
        <ul className="xp-chips">
          {value.map((v, i) => (
            <li key={i} className="chip neutral">
              {cellText(v, field.items ?? { type: 'string' })}
            </li>
          ))}
        </ul>
      );
    }
    case 'table': {
      const item = field.items;
      if (!item || !Array.isArray(value)) return <span className="muted">None</span>;
      const rows = value.filter(isRecord);
      return <DataTable columns={columnsOf(item)} rows={rows} title={labelOf(name, field)} />;
    }
    case 'cards': {
      const item = field.items;
      if (!item || !Array.isArray(value)) return <span className="muted">None</span>;
      return <CardList item={item} rows={value.filter(isRecord)} />;
    }
    case 'group': {
      if (!isRecord(value)) return <span className="muted">None</span>;
      return (
        <dl className="xp-facts">
          {Object.entries(field.properties ?? {}).map(([key, child]) => (
            <div key={key}>
              <dt>{labelOf(key, child)}</dt>
              <dd>
                <ValueView field={child} value={value[key]} name={key} depth={depth + 1} />
              </dd>
            </div>
          ))}
        </dl>
      );
    }
    default:
      return <Cell value={value} column={{ name, field }} />;
  }
}

/** A result with several fields, as labelled lines. */
export function ResultFacts(props: {
  schema: ExpertField;
  value: Record<string, unknown>;
}): JSX.Element {
  const entries = Object.entries(props.schema.properties ?? {});
  const known = new Set(entries.map(([key]) => key));
  const extra = Object.keys(props.value).filter((k) => !known.has(k));
  return (
    <dl className="xp-facts">
      {entries.map(([key, field]) => (
        <div key={key} className={wide(field) ? 'wide' : undefined}>
          <dt>{labelOf(key, field)}</dt>
          <dd>
            <ValueView field={field} value={props.value[key]} name={key} />
          </dd>
        </div>
      ))}
      {extra.length > 0 ? (
        <div>
          <dt>Other</dt>
          <dd className="muted">
            {extra.length === 1 ? '1 more value is' : `${extra.length} more values are`} not shown
            by this version.
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

function wide(field: ExpertField): boolean {
  const kind = controlFor(field);
  return kind === 'table' || kind === 'cards' || kind === 'group' || kind === 'long_text';
}

function CardList(props: { item: ExpertField; rows: Record<string, unknown>[] }): JSX.Element {
  const columns = columnsOf(props.item);
  const heading = columns.find((c) => c.field.type === 'string');
  const rest = columns.filter((c) => c !== heading);
  return (
    <ul className="xp-cards">
      {props.rows.map((row, index) => (
        <li key={index} className="xp-card">
          {heading ? (
            <h4>
              <Cell value={row[heading.name]} column={heading} />
            </h4>
          ) : null}
          <dl className="xp-facts compact">
            {rest.map((c) => (
              <div key={c.name}>
                <dt>{labelOf(c.name, c.field)}</dt>
                <dd>
                  <Cell value={row[c.name]} column={c} />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
