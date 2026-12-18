import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthStatus, HealthReport } from '@alter-ego/shared';
import { fetchHealth } from './api/health';
import { fetchAuthStatus, refreshCsrf } from './api/auth';
import { AuthView, performSignOut } from './components/AuthView';
import { HomeView } from './components/HomeView';
import { ProblemBoundary } from './components/ProblemBoundary';
import { ProblemsView } from './components/ProblemsView';
import { LogView } from './components/LogView';
import { LimitsView } from './components/LimitsView';
import { RulesView } from './components/RulesView';
import { ScheduleView } from './components/ScheduleView';
import { ProfileView } from './components/ProfileView';
import { TasksView } from './components/TasksView';
import { MemoryView } from './components/MemoryView';
import { DocumentsView } from './components/DocumentsView';
import { GrantsView } from './components/GrantsView';
import { ApprovalsView } from './components/ApprovalsView';
import { ActivityView } from './components/ActivityView';
import { ChatView } from './components/ChatView';
import { CasesView } from './components/CasesView';
import { CommandRail } from './components/CommandRail';
import { Rail } from './components/Rail';
import { TipLayer } from './components/TipLayer';
import { useRailHidden, useWideScreen } from './core/railState';
import { ExpertsView } from './experts/ExpertsView';
import { ScreenBar } from './core/AreaNav';
import { CoreProvider, useCore } from './core/CoreContext';
import { problems } from './core/problems';
import { pageLog } from './core/log';
import { useRoute } from './core/useRoute';
import { ProviderView } from './components/ProviderView';
import { SECTIONS } from './sections';
import { TALK_HASH } from '@alter-ego/shared';
import { desktop } from './core/desktop';
import { TalkWindow } from './voice/TalkWindow';

type HealthState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; report: HealthReport };

type AuthState =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; status: AuthStatus };

export function App() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });
  const [auth, setAuth] = useState<AuthState>({ kind: 'loading' });

  // Nothing can be sent before the page has its token, so the app waits for it.
  const [tokenAsked, setTokenAsked] = useState(false);

  const refreshHealth = useCallback(async () => {
    setHealth({ kind: 'loading' });
    try {
      const report = await fetchHealth();
      setHealth({ kind: 'ready', report });
    } catch (err) {
      setHealth({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuth({ kind: 'ready', status });
    } catch (err) {
      setAuth({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    void refreshAuth();
  }, [refreshHealth, refreshAuth]);

  // The in-memory CSRF token is lost on reload; re-fetch it once the session
  // is confirmed so POSTs (drafts, approvals, dispatch, secret key) work.
  useEffect(() => {
    if (auth.kind === 'ready' && auth.status.authenticated) {
      void refreshCsrf()
        // What went wrong before the sign-in can be sent now.
        .then(() => Promise.all([problems.flush(), pageLog.flush()]))
        .catch(() => {
          // A later POST surfaces the missing-token failure explicitly.
        })
        .finally(() => setTokenAsked(true));
    } else {
      setTokenAsked(false);
    }
  }, [auth]);

  const signedOut = auth.kind === 'ready' && !auth.status.authenticated;
  useEffect(() => {
    if (signedOut) {
      desktop?.report({ look: 'off', label: 'Signed out', canStop: false, voice: false });
    }
  }, [signedOut]);

  if (auth.kind === 'loading' || (auth.kind === 'ready' && !signedOut && !tokenAsked)) {
    return (
      <div className="app">
        <main className="main">
          <p className="muted">Checking authentication…</p>
        </main>
      </div>
    );
  }

  if (auth.kind === 'error') {
    return (
      <div className="app">
        <main className="main">
          <p className="error">Authentication status unavailable: {auth.message}</p>
          <button type="button" onClick={() => void refreshAuth()}>
            Retry
          </button>
        </main>
      </div>
    );
  }

  if (!auth.status.authenticated) {
    return <AuthView status={auth.status} onAuthenticated={() => void refreshAuth()} />;
  }

  if (window.location.hash === TALK_HASH) {
    return (
      <CoreProvider>
        <TalkWindow />
      </CoreProvider>
    );
  }

  return (
    <CoreProvider>
      <Shell
        health={health}
        onRefreshHealth={() => void refreshHealth()}
        onSignOut={() => void performSignOut(() => void refreshAuth())}
      />
    </CoreProvider>
  );
}

interface ShellProps {
  health: HealthState;
  onRefreshHealth: () => void;
  onSignOut: () => void;
}

/** The signed-in app: the header, what is inside the open area, and the open screen. */
function Shell({ health, onRefreshHealth, onSignOut }: ShellProps) {
  const route = useRoute();
  const { experts, tasks, snapshot } = useCore();
  const active = route.screen;
  // On narrow screens the rail is a drawer; it closes on Escape and on every move.
  const [railOpen, setRailOpen] = useState(false);
  // On wide screens the owner can hide it for more room; the choice is remembered.
  const wide = useWideScreen();
  const [railHidden, setRailHidden] = useRailHidden();
  const hidden = wide && railHidden;
  const moveFocus = useRef<'rail-hide' | 'rail-show' | null>(null);
  useEffect(() => {
    if (!moveFocus.current) return;
    document.getElementById(moveFocus.current)?.focus();
    moveFocus.current = null;
  }, [hidden]);
  const onMenuButton = () => {
    if (wide) {
      moveFocus.current = 'rail-hide';
      setRailHidden(false);
    } else setRailOpen(true);
  };
  useEffect(() => {
    setRailOpen(false);
  }, [route]);
  useEffect(() => {
    if (!railOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRailOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [railOpen]);
  // Another screen starts at its top, not where the last one was scrolled to.
  // The braces matter: newer browsers return a promise, which React would call as a cleanup.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [active]);
  const section = SECTIONS.find((item) => item.id === active);

  return (
    <div className="app app-shell" data-rail={hidden ? 'hidden' : railOpen ? 'open' : undefined}>
      <TipLayer />
      {!hidden && (
        <Rail
          route={route}
          experts={experts ?? []}
          tasks={tasks}
          waiting={snapshot.waiting}
          onClose={railOpen ? () => setRailOpen(false) : null}
          onHide={
            wide
              ? () => {
                  moveFocus.current = 'rail-show';
                  setRailHidden(true);
                }
              : null
          }
        />
      )}
      {railOpen && (
        <button
          type="button"
          className="rail-scrim"
          aria-label="Close the menu"
          onClick={() => setRailOpen(false)}
        />
      )}
      <div className="app-column">
        <CommandRail
          route={route}
          onSignOut={onSignOut}
          railHidden={hidden}
          onOpenRail={onMenuButton}
        />
        <ScreenBar route={route} />
        <ProblemBoundary key={active}>
          {active === 'home' ? (
            <main className="main main-bleed">
              <HomeView />
            </main>
          ) : active === 'experts' ? (
            <main className="main">
              <ExpertsView />
            </main>
          ) : (
            <main className="main">
              <header className="screen-head">
                <h1 className="screen-title">{section?.label}</h1>
                <p className="screen-lede">{section?.description}</p>
              </header>

              {active === 'memory' && <MemoryView />}
              {active === 'profile' && <ProfileView />}
              {active === 'documents' && <DocumentsView />}
              {active === 'cases' && <CasesView />}
              {active === 'chat' && <ChatView />}
              {active === 'limits' && <LimitsView />}
              {active === 'rules' && <RulesView />}
              {active === 'schedule' && <ScheduleView />}
              {active === 'tasks' && <TasksView />}
              {active === 'activity' && <ActivityView />}
              {active === 'problems' && <ProblemsView />}
              {active === 'log' && <LogView />}
              {active === 'grants' && <GrantsView />}
              {active === 'approvals' && <ApprovalsView />}
              {active === 'settings' && (
                <ProviderView>
                  <HealthPanel health={health} onRefresh={onRefreshHealth} />
                </ProviderView>
              )}
            </main>
          )}
        </ProblemBoundary>
      </div>
    </div>
  );
}

function HealthPanel({ health, onRefresh }: { health: HealthState; onRefresh: () => void }) {
  if (health.kind === 'loading') {
    return (
      <section className="panel">
        <p className="muted">Checking setup…</p>
      </section>
    );
  }

  if (health.kind === 'error') {
    return (
      <section className="panel">
        <div className="error-block">
          <h3>Setup status unavailable</h3>
          <p>{health.message}</p>
        </div>
        <div className="toolbar">
          <button type="button" className="btn" onClick={onRefresh}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  const { report } = health;
  const capabilities: ReadonlyArray<readonly [string, boolean]> = [
    ['Database', report.capabilities.database.available],
    ['Full-text search', report.capabilities.fullTextSearch.available],
    ['Vector storage', report.capabilities.vectorSearch.available],
    ['Semantic embeddings', report.capabilities.embedding.available],
    ['Provider', report.capabilities.provider.available],
    ['Browser', report.capabilities.browser.available],
  ];

  return (
    <section className="panel">
      <div className="health-row">
        <span className={`status-dot ${report.status}`} aria-hidden="true" />
        <strong>Status: {report.status}</strong>
        <span className="muted">
          v{report.version} · {report.setup.migrationsApplied} migration(s)
        </span>
        <button type="button" className="btn" onClick={onRefresh}>
          Refresh
        </button>
      </div>
      <ul className="capability-list">
        {capabilities.map(([name, available]) => (
          <li key={name} className={available ? 'ok' : 'unavailable'}>
            {name}: {available ? 'available' : 'unavailable'}
          </li>
        ))}
      </ul>
    </section>
  );
}
