import type { JSX } from 'react';
import { fetchExpertPage } from '../api/experts';
import { useCore } from '../core/CoreContext';
import { Failure, Loading } from '../experts/ExpertTabs';
import { LimitsTab } from '../experts/LimitsTab';
import { expertHash } from '../experts/route';
import { useLoad } from '../experts/useLoad';
import '../experts/experts.css';
import { Icon } from './Icon';

/** The limit that holds for all experts together, and the way to the limits of each one. */
export function LimitsView(): JSX.Element {
  const { experts, error } = useCore();
  if (experts === null) {
    return error === null ? <Loading what="limits" /> : <Failure message={error} />;
  }
  const first = experts[0];
  if (!first) return <p className="empty">No experts are installed yet.</p>;
  return (
    <div className="view xp">
      <Total expertId={first.id} />
      <section aria-labelledby="each-title">
        <h2 id="each-title">Each expert</h2>
        <ul className="link-rows">
          {experts.map((expert) => (
            <li key={expert.id}>
              <a href={expertHash(expert.id, 'limits')}>
                <Icon name={expert.icon} />
                <span>{expert.name}</span>
                <span className="muted">What it does alone, asks for, or never does</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** The total is one rule for all experts; the server shows it on the page of each of them. */
function Total({ expertId }: { expertId: string }): JSX.Element {
  const { result, reload, set } = useLoad(() => fetchExpertPage(expertId), `total-${expertId}`);
  if (result.state === 'loading') return <Loading what="the total" />;
  if (result.state === 'error') return <Failure message={result.message} onRetry={reload} />;
  return (
    <LimitsTab
      expertId={expertId}
      limits={result.data.limits.filter((l) => l.effect === 'outgoing')}
      onPage={set}
    />
  );
}
