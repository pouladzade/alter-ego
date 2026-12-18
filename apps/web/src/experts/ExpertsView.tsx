import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import type { ExpertPage, ExpertSummary } from '@alter-ego/shared';
import { fetchExpertPage, fetchExperts, saveExpertRules, switchExpert } from '../api/experts';
import { Icon } from '../components/Icon';
import { Switch } from '../components/Switch';
import { hashFor } from '../core/navigation';
import { useHash } from '../core/useRoute';
import './experts.css';
import {
  ActivityTab,
  Failure,
  Loading,
  PermissionsTab,
  ReportsTab,
  ResultsTab,
  SettingsTab,
  StartTab,
} from './ExpertTabs';
import { LimitsTab } from './LimitsTab';
import { NewRole, RoleTab } from './RoleForm';
import { RulesEditor } from './RulesEditor';
import { ExpertFileTab } from './ExpertFileTab';
import { InstallExpert } from './InstallExpert';
import {
  INSTALL,
  NEW_ROLE,
  expertHash,
  parseExpertHash,
  shownGroups,
  type ShownGroup,
  type ExpertRoute,
  type ExpertTab,
} from './route';
import { SitesContext } from './sites';
import { errorText, useLoad } from './useLoad';
import { whenText } from './taskInfo';
import { formatMinor } from './money';

function useExpertRoute(): ExpertRoute {
  const hash = useHash();
  return useMemo(() => parseExpertHash(hash), [hash]);
}

/** The experts area: the list and one generated page per expert. */
export function ExpertsView(): JSX.Element {
  const route = useExpertRoute();
  return (
    <div className="view xp">
      {route.id === null ? (
        <ExpertList />
      ) : route.id === NEW_ROLE ? (
        <NewRole />
      ) : route.id === INSTALL ? (
        <InstallExpert />
      ) : (
        <ExpertDetail key={route.id} id={route.id} tab={route.tab} />
      )}
    </div>
  );
}

/* ---------------------------------- list ---------------------------------- */

function ExpertList(): JSX.Element {
  const { result, reload } = useLoad(fetchExperts, 'list');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const toggle = async (expert: ExpertSummary): Promise<void> => {
    setBusy(expert.id);
    setProblem(null);
    try {
      await switchExpert(expert.id, !expert.on);
      reload();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <header className="screen-head">
        <div className="xp-head-action">
          <div>
            <h1 className="screen-title">Experts</h1>
            <p className="screen-lede">One clone. Each expert is something it can do.</p>
          </div>
          <div className="xp-head-buttons">
            <a className="btn" href={expertHash(INSTALL)}>
              <Icon name="upload" size="sm" />
              Install expert
            </a>
            <a className="btn primary" href={expertHash(NEW_ROLE)}>
              <Icon name="add" size="sm" />
              New role
            </a>
          </div>
        </div>
      </header>
      {problem ? <Failure message={problem} /> : null}
      {result.state === 'loading' ? <Loading what="experts" /> : null}
      {result.state === 'error' ? <Failure message={result.message} onRetry={reload} /> : null}
      {result.state === 'ready' && result.data.length === 0 ? (
        <p className="empty">No experts are installed yet.</p>
      ) : null}
      {result.state === 'ready' && result.data.length > 0 ? (
        <ul className="xp-spine">
          {result.data.map((expert) => (
            <li key={expert.id} className={expert.on ? 'xp-skill' : 'xp-skill off'}>
              <span className="xp-glyph" aria-hidden="true">
                <Icon name={expert.icon} size="md" />
              </span>
              <div className="xp-skill-main">
                <h2>
                  <a href={expertHash(expert.id, 'start')}>{expert.name}</a>
                </h2>
                <p className="muted">{expert.summary}</p>
                <p className="xp-chips">
                  <span className="notice">
                    {expert.lastActivityAt
                      ? `Last used ${whenText(expert.lastActivityAt)}`
                      : 'Not used yet'}
                  </span>
                  {expert.running > 0 ? (
                    <span className="chip running">{expert.running} running</span>
                  ) : null}
                  {expert.waiting > 0 ? (
                    <span className="chip warning">{expert.waiting} waiting for you</span>
                  ) : null}
                  {expert.unclear > 0 ? (
                    <span className="chip warning">{expert.unclear} unclear, check them</span>
                  ) : null}
                </p>
              </div>
              <Switch
                on={expert.on}
                label={`${expert.name} on or off`}
                busy={busy === expert.id}
                onToggle={() => void toggle(expert)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/* --------------------------------- detail --------------------------------- */

/** The heading of a tab when it shares its place with others. */
const SECTION_LABEL: Record<ExpertTab, string> = {
  start: 'Give it a task',
  results: 'Results',
  role: 'Role',
  rules: 'Rules',
  limits: 'Limits',
  settings: 'Settings',
  reports: 'Reports',
  permissions: 'What it may use',
  activity: 'What it did',
  file: 'Expert file',
};

function hasSettings(page: ExpertPage): boolean {
  return Object.keys(page.settings?.schema.properties ?? {}).length > 0;
}

/** Tabs with something to show; the others are left out. */
export function availableTabs(page: ExpertPage): ExpertTab[] {
  const tabs: ExpertTab[] = [];
  if (page.tasks.length > 0) tabs.push('start');
  if (page.tasks.some((t) => Object.keys(t.result.properties ?? {}).length > 0))
    tabs.push('results');
  if (page.role !== null) tabs.push('role');
  tabs.push('rules');
  if (page.limits.length > 0) tabs.push('limits');
  if (hasSettings(page) || page.permissions.facts.length > 0) tabs.push('settings');
  if (page.reports.length > 0) tabs.push('reports');
  tabs.push('permissions', 'activity', 'file');
  return tabs;
}

function ExpertDetail(props: { id: string; tab: ExpertTab }): JSX.Element {
  const { id } = props;
  const { result, reload, set } = useLoad(() => fetchExpertPage(id), `page-${id}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ready = result.state === 'ready';
  // A link to a tab further down in its place scrolls to it.
  useEffect(() => {
    if (!ready) return;
    const target = document.getElementById(`xp-sec-${props.tab}`);
    if (target && target.previousElementSibling !== null)
      target.scrollIntoView?.({ block: 'start' });
  }, [ready, props.tab]);

  const toggle = async (page: ExpertPage): Promise<void> => {
    setBusy(true);
    setProblem(null);
    try {
      set(await switchExpert(id, !page.expert.on));
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  if (result.state === 'loading') {
    return <Loading what="the expert" />;
  }
  if (result.state === 'error') {
    return <Failure message={result.message} onRetry={reload} />;
  }
  const page = result.data;
  const { groups, open } = shownGroups(availableTabs(page), props.tab);
  const shown: ExpertTab[] = open?.tabs ?? ['permissions'];
  const total = page.limits.find((l) => l.effect === 'outgoing');
  const pay = page.limits.find((l) => l.rule.money?.perMonth !== undefined && l.used.money);
  const { expert } = page;

  const tabBody = (tab: ExpertTab): JSX.Element => (
    <>
      {tab === 'start' ? <StartTab expertId={id} tasks={page.tasks} onStarted={reload} /> : null}
      {tab === 'results' ? <ResultsTab expertId={id} tasks={page.tasks} /> : null}
      {tab === 'role' && page.role ? <RoleTab id={id} role={page.role} onPage={set} /> : null}
      {tab === 'rules' ? (
        <>
          <RulesEditor
            rules={page.rules.own}
            placeholder="Never contact my current employer"
            empty={`No rules for ${expert.name} yet.`}
            save={async (rules) => set(await saveExpertRules(id, rules))}
          />
          <p className="muted">
            {expert.name} reads these before everything it writes and does. It follows them, but
            unlike limits the app cannot enforce them.
          </p>
          <a className="xp-about" href={hashFor('rules')}>
            <Icon name="shield" />
            <span>
              <strong>Rules for all experts</strong>
              <span className="muted">
                {page.rules.general.length === 0
                  ? 'None yet. You find them in Control, Rules.'
                  : `${page.rules.general.length} more, also for ${expert.name}.`}
              </span>
            </span>
          </a>
        </>
      ) : null}
      {tab === 'limits' ? (
        <>
          <LimitsTab
            expertId={id}
            limits={page.limits.filter((l) => l.effect !== 'outgoing')}
            onPage={set}
          />
          <a className="xp-about" href={hashFor('limits')}>
            <Icon name="limit" />
            <span>
              <strong>The total of all experts</strong>
              <span className="muted">
                It also holds for {expert.name}. You find it in Control, Limits.
              </span>
            </span>
          </a>
        </>
      ) : null}
      {tab === 'settings' && page.permissions.facts.length > 0 ? <AboutYouLink /> : null}
      {tab === 'settings' && page.settings && hasSettings(page) ? (
        <SettingsTab expertId={id} settings={page.settings} onPage={set} />
      ) : null}
      {tab === 'reports' ? <ReportsTab expertId={id} reports={page.reports} /> : null}
      {tab === 'permissions' ? <PermissionsTab permissions={page.permissions} /> : null}
      {tab === 'activity' ? <ActivityTab expertId={id} tasks={page.tasks} /> : null}
      {tab === 'file' ? <ExpertFileTab id={id} name={expert.name} onPage={set} /> : null}
    </>
  );

  return (
    <SitesContext.Provider value={page.permissions.sites}>
      <header className="xp-head">
        <span className="xp-glyph big" aria-hidden="true">
          <Icon name={expert.icon} size="lg" />
        </span>
        <div className="xp-grow">
          <h1 className="screen-title">{expert.name}</h1>
          <p className="muted">{expert.summary}</p>
        </div>
        <Switch
          on={expert.on}
          busy={busy}
          label={`${expert.name} on or off`}
          onToggle={() => void toggle(page)}
        />
      </header>
      {problem ? <Failure message={problem} /> : null}
      <Strip page={page} totalOnly={total} payOnly={pay} />
      {expert.unclear > 0 ? (
        <div className="xp-waiting" role="status">
          <h2>
            <Icon name="warning" size="md" />
            {expert.unclear === 1 ? '1 action is unclear' : `${expert.unclear} actions are unclear`}
          </h2>
          <p>
            An outgoing action may or may not have happened. It is not repeated until you have
            checked it. See Activity.
          </p>
        </div>
      ) : null}
      <Tabs id={id} groups={groups} current={open?.id ?? 'work'} />
      <div
        id="xp-panel"
        aria-labelledby={`xp-tab-${open?.id ?? 'work'}`}
        className="xp-panel"
        data-group={open?.id}
      >
        {shown.map((tab) => (
          <section key={tab} id={`xp-sec-${tab}`} className={`xp-section xp-section-${tab}`}>
            {shown.length > 1 ? <h2 className="xp-section-title">{SECTION_LABEL[tab]}</h2> : null}
            {tabBody(tab)}
          </section>
        ))}
      </div>
    </SitesContext.Provider>
  );
}

/** Shown for experts that answer for the owner; those answers are shared, so they live in one place. */
function AboutYouLink(): JSX.Element {
  return (
    <a className="xp-about" href={hashFor('profile')}>
      <Icon name="profile" />
      <span>
        <strong>Your answers</strong>
        <span className="muted">This expert fills in forms from what you wrote in About you.</span>
      </span>
    </a>
  );
}

function Strip(props: {
  page: ExpertPage;
  totalOnly: ExpertPage['limits'][number] | undefined;
  payOnly: ExpertPage['limits'][number] | undefined;
}): JSX.Element | null {
  const { totalOnly: total, payOnly: pay, page } = props;
  const parts: JSX.Element[] = [];
  if (total && total.rule.perDay !== undefined) {
    parts.push(
      <div key="t">
        <b>
          {total.used.today} of {total.rule.perDay}
        </b>{' '}
        actions today, all experts
      </div>,
    );
  }
  if (pay?.rule.money?.perMonth !== undefined && pay.used.money) {
    parts.push(
      <div key="m">
        <b>{formatMinor(pay.used.money.month, pay.rule.money.currency)}</b> of{' '}
        {formatMinor(pay.rule.money.perMonth, pay.rule.money.currency)} this month
      </div>,
    );
  }
  if (page.expert.running > 0) {
    parts.push(
      <div key="r">
        <b>{page.expert.running}</b> running
      </div>,
    );
  }
  if (page.expert.waiting > 0) {
    parts.push(
      <div key="w">
        <b>{page.expert.waiting}</b> waiting for you
      </div>,
    );
  }
  return parts.length > 0 ? <div className="xp-strip">{parts}</div> : null;
}

function Tabs(props: { id: string; groups: ShownGroup[]; current: string }): JSX.Element {
  const refs = useRef<Record<string, HTMLAnchorElement | null>>({});
  useEffect(() => {
    refs.current[props.current]?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [props.current]);
  const go = useCallback(
    (group: ShownGroup) => {
      window.location.hash = expertHash(props.id, group.tabs[0]);
      requestAnimationFrame(() => refs.current[group.id]?.focus());
    },
    [props.id],
  );
  const onKey = (e: KeyboardEvent<HTMLElement>): void => {
    const index = props.groups.findIndex((g) => g.id === props.current);
    const count = props.groups.length;
    let next: number;
    if (e.key === 'ArrowRight') next = (index + 1) % count;
    else if (e.key === 'ArrowLeft') next = (index - 1 + count) % count;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = count - 1;
    else return;
    e.preventDefault();
    const target = props.groups[next];
    if (target) go(target);
  };
  return (
    <nav className="xp-tabs" aria-label="This expert" onKeyDown={onKey}>
      {props.groups.map((group) => (
        <a
          key={group.id}
          id={`xp-tab-${group.id}`}
          ref={(node) => {
            refs.current[group.id] = node;
          }}
          href={expertHash(props.id, group.tabs[0])}
          aria-current={group.id === props.current ? 'page' : undefined}
          tabIndex={group.id === props.current ? 0 : -1}
        >
          {group.label}
        </a>
      ))}
    </nav>
  );
}
