import { useState, type JSX } from 'react';
import { listApprovals } from '../api/authority';
import { dismissAllNews, dismissNews, fetchNews } from '../api/news';
import { fetchExpertPage } from '../api/experts';
import { useCore } from '../core/CoreContext';
import { hashFor } from '../core/navigation';
import { useLoad } from '../experts/useLoad';
import { useSideHidden } from '../core/railState';
import { Icon } from './Icon';
import { usageText } from '../experts/limits';
import { Conversation } from './Conversation';
import { conversationOf } from './conversation';
import { CortexField } from './CortexField';
import { clockTime } from './cortexState';
import { checkWords, doneToday, needItems, newsLink } from './homeDesk';
import { askingTasks, questionTasks } from './taskAttention';
import './agent.css';

/**
 * The start page. In the middle the living core, what it does in one sentence,
 * and the conversation; beside it what needs the owner and what got done today.
 */
export function HomeView(): JSX.Element {
  const { snapshot, events, settings, error, tasks } = useCore();
  const waiting = askingTasks(tasks).length + questionTasks(tasks).length > 0;
  const [sideHidden, setSideHidden] = useSideHidden();
  const needs = snapshot.waiting ?? 0;
  return (
    <div className="home-desk" data-side-hidden={sideHidden ? '' : undefined}>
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
      {sideHidden ? (
        <button
          type="button"
          className="home-side-show"
          aria-label={
            needs > 0
              ? `Show Needs you and Today, ${needs} waiting for you`
              : 'Show Needs you and Today'
          }
          data-tip="Show Needs you, What's new and Today."
          onClick={() => setSideHidden(false)}
        >
          <Icon name="sidebar" />
          {needs > 0 && <span className="home-side-count">{needs}</span>}
        </button>
      ) : (
        <aside className="home-side" aria-label="Needs you and today">
          <button
            type="button"
            className="home-side-hide"
            aria-label="Hide this column"
            data-tip="Hide this column for more room. The button at the right edge brings it back, with a count when something waits for you."
            onClick={() => setSideHidden(true)}
          >
            <Icon name="sidebar" />
          </button>
          <NeedsYou />
          <WhatsNew />
          <Today />
        </aside>
      )}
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

/**
 * What regular checks found that is new. The text comes from websites, so it is shown as plain
 * text and never read as words of the clone. Nothing here starts a task.
 */
function WhatsNew(): JSX.Element | null {
  const { tasks, now } = useCore();
  // Read again whenever a task ends: a finished check may have found something. The coarse
  // clock reloads every few minutes, so items held for quiet hours appear once they are due.
  const ended = (tasks ?? []).filter((t) => t.finishedAt !== null).length;
  const slot = Math.floor(now / (5 * 60_000));
  const news = useLoad(fetchNews, `news-${ended}-${slot}`);
  const [problem, setProblem] = useState<string | null>(null);
  if (news.result.state !== 'ready') return null;
  const { items, checks } = news.result.data;
  // Without any regular check there is nothing to say here.
  if (checks.length === 0 && items.length === 0) return null;

  const act = async (work: () => Promise<unknown>): Promise<void> => {
    setProblem(null);
    try {
      await work();
      news.reload();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };
  const shownAt = Date.now();
  return (
    <section className="home-block" aria-labelledby="home-news">
      <div className="home-block-head">
        <h2 id="home-news">
          What's new
          {items.length > 0 && <span className="rail-count">{items.length}</span>}
        </h2>
        {items.length > 1 && (
          <button
            type="button"
            className="btn quiet"
            onClick={() => void act(() => dismissAllNews(items.map((item) => item.id)))}
          >
            Clear all
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="muted">Nothing new since the last look.</p>
      ) : (
        <ul className="news-list">
          {items.slice(0, 6).map((item) => {
            const link = newsLink(item.address);
            return (
              <li key={item.id} className="news-item">
                <p className="news-title">
                  {link ? (
                    <a href={link} target="_blank" rel="noopener noreferrer">
                      {item.title || 'Without a title'}
                    </a>
                  ) : (
                    item.title || 'Without a title'
                  )}
                </p>
                {item.line && <p className="news-line">{item.line}</p>}
                <p className="news-meta">
                  {item.expertName} · {clockTime(item.foundAt)}
                  <button
                    type="button"
                    className="btn quiet news-done"
                    aria-label={`Clear ${item.title || 'this item'}`}
                    onClick={() => void act(() => dismissNews(item.id))}
                  >
                    Clear
                  </button>
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {checks.length > 0 && (
        <ul className="news-checks">
          {checks.map((check) => (
            <li
              key={check.scheduleId}
              data-failed={check.lastFailed || check.missed ? '' : undefined}
            >
              {checkWords(check, shownAt)}
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p className="error-block" role="alert">
          {problem}
        </p>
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
