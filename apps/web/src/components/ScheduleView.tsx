import type { JSX } from 'react';
import { fetchSchedules } from '../api/schedules';
import { useCore } from '../core/CoreContext';
import { Failure, Loading } from '../experts/ExpertTabs';
import { expertHash } from '../experts/route';
import { ScheduleList } from '../experts/ScheduleList';
import { useLoad } from '../experts/useLoad';
import '../experts/experts.css';
import { Icon } from './Icon';

/** Everything that happens by itself, and the way to add more. */
export function ScheduleView(): JSX.Element {
  const { experts, tasks, settings } = useCore();
  const state = (tasks ?? []).map((t) => `${t.id}:${t.status}`).join();
  const { result, reload } = useLoad(fetchSchedules, `schedules-${state}-${settings?.paused}`);
  return (
    <div className="view xp">
      {result.state === 'loading' ? <Loading what="schedule" /> : null}
      {result.state === 'error' ? <Failure message={result.message} onRetry={reload} /> : null}
      {result.state === 'ready' ? (
        result.data.length === 0 ? (
          <p className="empty">
            Nothing planned yet. Tell your clone on Home, for example “look for new jobs every
            morning at 9”, or choose “At set times” when you start a task of an expert.
          </p>
        ) : (
          <ScheduleList schedules={result.data} showExpert onChanged={reload} />
        )
      ) : null}
      <p className="muted">
        This works while this computer and the app are on. A time that was missed is made up for
        once. Your limits hold as always.
      </p>
      <section aria-labelledby="schedule-add">
        <h2 id="schedule-add">Plan something new</h2>
        <ul className="link-rows">
          {(experts ?? []).map((expert) => (
            <li key={expert.id}>
              <a href={expertHash(expert.id)}>
                <Icon name={expert.icon} />
                <span>{expert.name}</span>
                <span className="muted">{expert.summary}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
