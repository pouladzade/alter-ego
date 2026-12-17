import { useCallback, useEffect, useState } from 'react';
import type { AuthStatus, HealthReport } from '@alter-ego/shared';
import { fetchHealth } from './api/health';
import { fetchAuthStatus, refreshCsrf } from './api/auth';
import { AuthView, performSignOut } from './components/AuthView';
import { AgentView } from './components/AgentView';
import { MemoryView } from './components/MemoryView';
import { DocumentsView } from './components/DocumentsView';
import { GrantsView } from './components/GrantsView';
import { ApprovalsView } from './components/ApprovalsView';
import { ActivityView } from './components/ActivityView';
import { ChatView } from './components/ChatView';
import { CasesView } from './components/CasesView';
import { MailJobsView } from './components/MailJobsView';
import { CommandRail } from './components/CommandRail';
import { ExpertsView } from './experts/ExpertsView';
import { AreaNav } from './core/AreaNav';
import { CoreProvider, useCore } from './core/CoreContext';
import { navigateTo } from './core/navigation';
import { useRoute } from './core/useRoute';
import { ProviderView } from './components/ProviderView';
import { CortexMark, Wordmark } from './components/Brand';
import { SECTIONS } from './sections';

type QueueKind = 'gmail_send' | 'linkedin_search';

type HealthState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; report: HealthReport };

type AuthState =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; status: AuthStatus };

export function App() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });
  const [auth, setAuth] = useState<AuthState>({ kind: 'loading' });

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
      void refreshCsrf().catch(() => {
        // A later POST surfaces the missing-token failure explicitly.
      });
    }
  }, [auth]);

  if (auth.kind === 'loading') {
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
    return (
      <div className="app">
        <header className="header">
          <CortexMark className="brand-mark-icon" />
          <Wordmark className="brand-mark" />
          <span className="subtitle">personal digital representative</span>
        </header>
        <main className="main">
          <AuthView status={auth.status} onAuthenticated={() => void refreshAuth()} />
        </main>
      </div>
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

/** The signed-in app: the rail, the five areas and the open screen. */
function Shell({ health, onRefreshHealth, onSignOut }: ShellProps) {
  const route = useRoute();
  const { snapshot } = useCore();
  const [queueKind, setQueueKind] = useState<QueueKind | null>(null);
  const active = route.screen;
  // Another screen starts at its top, not where the last one was scrolled to.
  useEffect(() => window.scrollTo(0, 0), [active]);
  const activeSection = SECTIONS.find((section) => section.id === active);

  return (
    <div className="app">
      <CommandRail onSignOut={onSignOut} />
      <AreaNav route={route} waiting={snapshot.waiting} />

      {active === 'agent' ? (
        <main className="main main-bleed">
          <AgentView
            area={route.area}
            initialKind={queueKind}
            onQueueConsumed={() => setQueueKind(null)}
          />
        </main>
      ) : active === 'experts' ? (
        <main className="main">
          <ExpertsView />
        </main>
      ) : (
        <main className="main">
          {active !== 'mail-jobs' && (
            <header className="screen-head">
              <h1 className="screen-title">{activeSection ? activeSection.label : 'Chat'}</h1>
              <p className="screen-lede">{activeSection ? activeSection.description : ''}</p>
            </header>
          )}

          {active === 'chat' && <ChatView />}
          {active === 'memory' && <MemoryView />}
          {active === 'documents' && <DocumentsView />}
          {active === 'cases' && <CasesView />}
          {active === 'grants' && <GrantsView />}
          {active === 'approvals' && <ApprovalsView />}
          {active === 'activity' && <ActivityView />}
          {active === 'settings' && <ProviderView />}
          {active === 'mail-jobs' && (
            <MailJobsView
              onQueue={(kind) => {
                setQueueKind(kind);
                navigateTo('agent');
              }}
            />
          )}

          {active !== 'mail-jobs' && <HealthPanel health={health} onRefresh={onRefreshHealth} />}
        </main>
      )}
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
