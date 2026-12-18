import type { JSX } from 'react';
import { listApprovals } from '../api/authority';
import { fetchExpertPage } from '../api/experts';
import { useCore } from '../core/CoreContext';
import { hashFor } from '../core/navigation';
import { useLoad } from '../experts/useLoad';
import { usageText } from '../experts/limits';
import { Conversation } from './Conversation';
import { conversationOf } from './conversation';
import { CortexField } from './CortexField';
import { clockTime } from './cortexState';
import { doneToday, needItems } from './homeDesk';
import { askingTasks } from './taskAttention';
import './agent.css';

/**
 * The start page. In the middle the living core, what it does in one sentence,
 * and the conversation; beside it what needs the owner and what got done today.
 */
export function HomeView(): JSX.Element {
  const { snapshot, events, settings, error, tasks } = useCore();
  const waiting = askingTasks(tasks).length > 0;
  return (
    <div className="home-desk">
      {/* The core makes room as soon as there is something to read, and more when a draft waits. */}
      <div
        className="home"
        data-talk={waiting || conversationOf(events).length > 0 ? '' : undefined}
        data-waiting={waiting ? '' : undefined}
      >
        {settings?.paused && settings.pausedReason && (
          <p className="ag-banner" role="status">
            <strong>Stopped.</strong> {settings.pausedReason}
          </p>
        )}
        {error && (
          <p className="ag-banner ag-banner-error" role="alert">
            {error}
          </p>
        )}
        <CortexField snapshot={snapshot} />
        <Conversation events={events} latestOnly />
      </div>
      <aside className="home-side" aria-label="Needs you and today">
        <NeedsYou />
        <Today />
      </aside>
    </div>
  );
}

function NeedsYou(): JSX.Element {
  const { tasks, snapshot } = useCore();
  // Read again whenever the count of waiting things changes.
  const approvals = useLoad(listApprovals, `approvals-${snapshot.waiting ?? 'unknown'}`);
  const items = needItems(tasks, approvals.result.state === 'ready' ? approvals.result.data : null);
  return (
    <section className="home-block" aria-labelledby="home-needs">
      <h2 id="home-needs">
        Needs you
        {items.length > 0 && <span className="rail-count">{items.length}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="muted">Nothing waits for you.</p>
      ) : (
        <ul className="need-list">
          {items.slice(0, 4).map((item) => (
            <li key={item.key} className="need-card">
              <p className="need-title">{item.title}</p>
              <p className="need-detail">{item.detail}</p>
              <a className="btn primary" href={hashFor('approvals')}>
                {item.action}
              </a>
            </li>
          ))}
          {items.length > 4 && (
            <li>
              <a href={hashFor('approvals')}>{items.length - 4} more</a>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function Today(): JSX.Element {
  const { tasks, experts, runner } = useCore();
  const now = Date.now();
  const done = doneToday(tasks, now);
  const first = experts?.[0]?.id ?? null;
  // The total for all experts is shown on the page of each expert; any one will do.
  const total = useLoad(
    () => (first === null ? Promise.resolve(null) : fetchExpertPage(first)),
    `today-${first ?? 'none'}-${done.length}`,
  );
  const outgoing =
    total.result.state === 'ready'
      ? total.result.data?.limits.find((l) => l.effect === 'outgoing')
      : undefined;
  const usage = outgoing ? usageText(outgoing.used, outgoing.rule) : null;
  const rest = runner?.resting ? `goes on at ${clockTime(runner.resting.until)}` : null;
  return (
    <section className="home-block" aria-labelledby="home-today">
      <div className="home-block-head">
        <h2 id="home-today">Today</h2>
        {usage?.today && (
          <span className="muted">{[usage.today, rest].filter(Boolean).join(' · ')}</span>
        )}
      </div>
      {usage?.ratio !== null && usage?.ratio !== undefined && (
        <div
          className="home-meter"
          role="img"
          aria-label={`${usage.today ?? ''} of the outgoing actions`}
        >
          <span style={{ width: `${Math.round(usage.ratio * 100)}%` }} />
        </div>
      )}
      {done.length === 0 ? (
        <p className="muted">Nothing finished yet today.</p>
      ) : (
        <ol className="done-list">
          {done.map((item) => (
            <li key={item.key} data-failed={item.failed ? '' : undefined}>
              <time>{item.time}</time>
              <span>{item.text}</span>
            </li>
          ))}
        </ol>
      )}
      <a className="home-more" href={hashFor('tasks')}>
        Everything in History
      </a>
    </section>
  );
}
