import type { JSX } from 'react';
import { fetchGeneralRules, saveGeneralRules } from '../api/experts';
import { useCore } from '../core/CoreContext';
import { Failure, Loading } from '../experts/ExpertTabs';
import { expertHash } from '../experts/route';
import { RulesEditor } from '../experts/RulesEditor';
import { useLoad } from '../experts/useLoad';
import '../experts/experts.css';
import { Icon } from './Icon';

/** The rules that hold for everyone, and the way to the rules of each expert. */
export function RulesView(): JSX.Element {
  const { experts } = useCore();
  const { result, reload, set } = useLoad(fetchGeneralRules, 'rules');
  return (
    <div className="view xp">
      {result.state === 'loading' ? <Loading what="rules" /> : null}
      {result.state === 'error' ? <Failure message={result.message} onRetry={reload} /> : null}
      {result.state === 'ready' ? (
        <RulesEditor
          rules={result.data.rules}
          placeholder="Never mention my salary unless I say so"
          empty="No rules yet. Write one, or tell your clone on Home."
          save={async (rules) => set(await saveGeneralRules(rules))}
        />
      ) : null}
      <p className="muted">
        Your clone reads these before everything it writes and does. It follows them, but unlike
        limits the app cannot enforce them.
      </p>
      <section aria-labelledby="rules-each">
        <h2 id="rules-each">Only for one expert</h2>
        <ul className="link-rows">
          {(experts ?? []).map((expert) => (
            <li key={expert.id}>
              <a href={expertHash(expert.id, 'rules')}>
                <Icon name={expert.icon} />
                <span>{expert.name}</span>
                <span className="muted">Rules of this expert</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
