import { useCallback, useEffect, useState } from 'react';
import type { AuthStatus, HealthReport } from '@alter-ego/shared';
import { fetchHealth } from './api/health';
import { fetchAuthStatus } from './api/auth';
import { AuthView, performSignOut } from './components/AuthView';
import { refreshCsrf } from './api/auth';
import { AgentView } from './components/AgentView';
import { MemoryView } from './components/MemoryView';
import { DocumentsView } from './components/DocumentsView';
import { GrantsView } from './components/GrantsView';
import { ApprovalsView } from './components/ApprovalsView';
import { ActivityView } from './components/ActivityView';
import { ChatView } from './components/ChatView';
import { CasesView } from './components/CasesView';
import { Icon, type IconName } from './components/Icon';
import { ProviderView } from './components/ProviderView';
import { ThemeControl } from './components/ThemeControl';

type SectionId =
  | 'agent'
  | 'chat'
  | 'memory'
  | 'documents'
  | 'cases'
  | 'approvals'
  | 'grants'
  | 'activity'
  | 'settings';

interface Section {
  id: SectionId;
  label: string;
  description: string;
}

/* Nav icons where a matching id exists in the Cortex sprite (design/cortex/icons.svg).
   Sections without a match render text only. */
const SECTION_ICONS: Record<SectionId, IconName | undefined> = {
  agent: undefined,
  chat: 'chat',
  memory: 'memory',
  documents: 'document',
  cases: 'case',
  approvals: 'approval',
  grants: 'grant',
  activity: 'activity',
  settings: 'settings',
};

function navIcon(id: SectionId) {
  const name = SECTION_ICONS[id];
  return name ? <Icon name={name} /> : null;
}

const SECTIONS: readonly Section[] = [
  {
    id: 'agent',
    label: 'Agent',
    description: 'Queue, limits, and live status for the browser agent.',
  },
  {
    id: 'chat',
    label: 'Chat',
    description:
      'One conversation entry point for questions, directions, and structured clarifications.',
  },
  {
    id: 'memory',
    label: 'Memory',
    description: 'Browse and correct claims with review state and supersession history.',
  },
  {
    id: 'documents',
    label: 'Documents',
    description: 'Vault intake, extraction, and retrieval over rebuildable search indexes.',
  },
  {
    id: 'cases',
    label: 'Cases',
    description: 'Goals and domain cases with state, progress, and pause/stop controls.',
  },
  {
    id: 'approvals',
    label: 'Approvals',
    description: 'Review exact payloads before any external effect is dispatched.',
  },
  {
    id: 'grants',
    label: 'Grants',
    description: 'Scoped read/process/disclose/act authority for runs, agents, and cases.',
  },
  {
    id: 'activity',
    label: 'Activity',
    description: 'A timeline of runs, actions, disclosures, and usage accounting.',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Accounts, provider authentication, backups, and diagnostics.',
  },
];

type HealthState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; report: HealthReport };

type AuthState =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; status: AuthStatus };

export function App() {
  const [active, setActive] = useState<SectionId>('agent');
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
          <span className="brand">alter-ego</span>
          <span className="subtitle">personal digital representative</span>
        </header>
        <main className="main">
          <AuthView status={auth.status} onAuthenticated={() => void refreshAuth()} />
        </main>
      </div>
    );
  }

  const activeSection = SECTIONS.find((section) => section.id === active);

  return (
    <div className="app">
      <header className="header">
        <span className="brand">alter-ego</span>
        <span className="subtitle">personal digital representative</span>
        <ThemeControl />
        <button
          type="button"
          className="signout"
          onClick={() => void performSignOut(() => void refreshAuth())}
        >
          Sign out
        </button>
      </header>

      <div className="layout">
        <nav className="sidebar" aria-label="Primary">
          <ul>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <button
                  type="button"
                  className={section.id === active ? 'nav-item active' : 'nav-item'}
                  onClick={() => setActive(section.id)}
                >
                  {navIcon(section.id)}
                  {section.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {active === 'agent' ? (
          <main className="main main-bleed">
            <AgentView />
          </main>
        ) : (
          <main className="main">
            <h2>{activeSection ? activeSection.label : 'Chat'}</h2>
            <p>{activeSection ? activeSection.description : ''}</p>

            {active === 'chat' && <ChatView />}
            {active === 'memory' && <MemoryView />}
            {active === 'documents' && <DocumentsView />}
            {active === 'cases' && <CasesView />}
            {active === 'grants' && <GrantsView />}
            {active === 'approvals' && <ApprovalsView />}
            {active === 'activity' && <ActivityView />}
            {active === 'settings' && <ProviderView />}
            {active !== 'chat' &&
              active !== 'memory' &&
              active !== 'documents' &&
              active !== 'cases' &&
              active !== 'grants' &&
              active !== 'approvals' &&
              active !== 'activity' &&
              active !== 'settings' && (
                <p className="muted">
                  This view is part of the V1 plan and is not yet implemented in this stage.
                </p>
              )}

            <HealthPanel health={health} onRefresh={() => void refreshHealth()} />
          </main>
        )}
      </div>
    </div>
  );
}

function HealthPanel({ health, onRefresh }: { health: HealthState; onRefresh: () => void }) {
  if (health.kind === 'loading') {
    return (
      <section className="health-panel">
        <span className="muted">Checking setup…</span>
      </section>
    );
  }

  if (health.kind === 'error') {
    return (
      <section className="health-panel error">
        <p>Setup status unavailable: {health.message}</p>
        <button type="button" onClick={onRefresh}>
          Retry
        </button>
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
    <section className="health-panel">
      <div className="health-row">
        <span className={`status-dot ${report.status}`} aria-hidden="true" />
        <strong>Status: {report.status}</strong>
        <span className="muted">
          v{report.version} · {report.setup.migrationsApplied} migration(s)
        </span>
        <button type="button" onClick={onRefresh}>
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
