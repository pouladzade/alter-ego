import { useState, type JSX } from 'react';
import type { LimitView, ReportBlockData } from '@alter-ego/shared';
import { Chart } from './Chart';
import { DataTable } from './DataTable';
import { formatMinorAmount } from './money';
import { figureText, originText, type TableColumn } from './reports';
import { safeLink } from './links';
import { useSites } from './sites';
import { usageText } from './limits';

export const UNKNOWN_BLOCK = 'This part of the report is not supported by this version of the app.';

function Meter(props: { ratio: number | null }): JSX.Element | null {
  if (props.ratio === null) return null;
  const percent = Math.round(props.ratio * 100);
  return (
    <div
      className={props.ratio >= 0.8 ? 'xp-meter high' : 'xp-meter'}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label="Used"
    >
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}

function Origin(props: { origin: 'app' | 'expert' }): JSX.Element {
  return <span className="xp-from">{originText(props.origin)}</span>;
}

export function LimitUsage(props: { limit: LimitView }): JSX.Element {
  const { limit } = props;
  const usage = usageText(limit.used, limit.rule);
  return (
    <>
      {usage.today || usage.month ? (
        <p className="xp-usage">
          {usage.today ? <strong>{usage.today}</strong> : null}
          {usage.today && usage.month ? ' · ' : null}
          {usage.month ? <strong>{usage.month}</strong> : null}
        </p>
      ) : null}
      <Meter ratio={usage.ratio} />
      <p>{limit.sentence}</p>
    </>
  );
}

function ChartBlock(props: { block: Extract<ReportBlockData, { type: 'chart' }> }): JSX.Element {
  const { block } = props;
  const [asTable, setAsTable] = useState(false);
  const title = block.title ?? 'Chart';
  const columns: TableColumn[] = [
    { name: 'label', field: { type: 'string', title: 'Period' } },
    {
      name: 'value',
      field: block.currency
        ? { type: 'integer', view: 'money', currency: block.currency, title: 'Amount' }
        : { type: 'number', title: 'Count' },
    },
  ];
  return (
    <section className="xp-block wide" aria-label={title}>
      <header>
        <h3>{title}</h3>
        <Origin origin={block.origin} />
      </header>
      {block.points.length === 0 ? (
        <p className="empty">No entries in this month.</p>
      ) : asTable ? (
        <DataTable columns={columns} rows={block.points} title={title} tools={false} />
      ) : (
        <Chart kind={block.kind} points={block.points} currency={block.currency} title={title} />
      )}
      {block.currency && !asTable ? <p className="notice">Amounts in {block.currency}.</p> : null}
      {block.points.length > 0 ? (
        <button
          type="button"
          className="btn quiet xp-alt"
          aria-pressed={asTable}
          onClick={() => setAsTable(!asTable)}
        >
          {asTable ? 'Show as chart' : 'Show as table'}
        </button>
      ) : null}
    </section>
  );
}

export function ReportBlock(props: { block: ReportBlockData }): JSX.Element {
  const sites = useSites();
  // The server may send a block this version does not know.
  const block = props.block as ReportBlockData | { type: string };
  switch (block.type) {
    case 'number': {
      const b = block as Extract<ReportBlockData, { type: 'number' }>;
      return (
        <section className="xp-block" aria-label={b.label}>
          <header>
            <h3>{b.label}</h3>
            <Origin origin={b.origin} />
          </header>
          <p className="xp-figure">
            {b.currency ? (
              <>
                {formatMinorAmount(b.value, b.currency)} <small>{b.currency}</small>
              </>
            ) : (
              figureText(b.value, null)
            )}
          </p>
        </section>
      );
    }
    case 'limit': {
      const b = block as Extract<ReportBlockData, { type: 'limit' }>;
      return (
        <section className="xp-block" aria-label={b.limit.label}>
          <header>
            <h3>{b.limit.label}</h3>
            <Origin origin="app" />
          </header>
          <LimitUsage limit={b.limit} />
        </section>
      );
    }
    case 'chart':
      return <ChartBlock block={block as Extract<ReportBlockData, { type: 'chart' }>} />;
    case 'table': {
      const b = block as Extract<ReportBlockData, { type: 'table' }>;
      const title = b.title ?? 'Table';
      return (
        <section className="xp-block wide" aria-label={title}>
          <header>
            <h3>{title}</h3>
            <Origin origin={b.origin} />
          </header>
          <DataTable columns={b.columns} rows={b.rows} title={title} />
        </section>
      );
    }
    case 'cards': {
      const b = block as Extract<ReportBlockData, { type: 'cards' }>;
      const title = b.title ?? 'Results';
      return (
        <section className="xp-block wide" aria-label={title}>
          <header>
            <h3>{title}</h3>
            <Origin origin="expert" />
          </header>
          {b.items.length === 0 ? (
            <p className="empty">No entries in this month.</p>
          ) : (
            <ul className="xp-cards">
              {b.items.map((item, index) => {
                const href = safeLink(item.link, sites);
                return (
                  <li key={index} className="xp-card">
                    <h4>{item.heading}</h4>
                    <dl className="xp-facts compact">
                      {item.details.map((d, i) => (
                        <div key={i}>
                          <dt>{d.label}</dt>
                          <dd>{d.value}</dd>
                        </div>
                      ))}
                    </dl>
                    {href ? (
                      <a className="link" href={href} target="_blank" rel="noreferrer">
                        Open the page
                      </a>
                    ) : item.link ? (
                      <p className="xp-plain small">{item.link}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      );
    }
    case 'text': {
      const b = block as Extract<ReportBlockData, { type: 'text' }>;
      return (
        <section className="xp-block wide">
          <p className="muted xp-pre">{b.text}</p>
        </section>
      );
    }
    default:
      return (
        <section className="xp-block">
          <p className="notice">{UNKNOWN_BLOCK}</p>
        </section>
      );
  }
}
