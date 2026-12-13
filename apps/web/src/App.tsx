import { useCallback, useEffect, useState } from 'react';
import type { HealthReport } from '@alter-ego/shared';
import { fetchHealth } from './api/health';
import { MemoryView } from './components/MemoryView';
import { DocumentsView } from './components/DocumentsView';

type SectionId = 'chat' | 'memory' | 'documents' | 'cases' | 'approvals' | 'activity' | 'settings';

interface Section {
  id: SectionId;
  label: string;
  description: string;
}

const SECTIONS: readonly Section[] = [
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
    id: 'activity',
    label: 'Activity',
    description: 'A timeline of runs, actions, disclosures, and usage accounting.',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Accounts, grants, provider authentication, backups, and diagnostics.',
  },
];

type HealthState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; report: HealthReport };

export function App() {
  const [active, setActive] = useState<SectionId>('chat');
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  const refreshHealth = useCallback(async () => {
    setHealth({ kind: 'loading' });
    try {
      const report = await fetchHealth();
      setHealth({ kind: 'ready', report });
    } catch (err) {
      setHealth({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const activeSection = SECTIONS.find((section) => section.id === active);

  return (
    <div className="app">
      <header className="header">
        <span className="brand">alter-ego</span>
        <span className="subtitle">personal digital representative</span>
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
                  {section.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <main className="main">
          <h2>{activeSection ? activeSection.label : 'Chat'}</h2>
          <p>{activeSection ? activeSection.description : ''}</p>

          {active === 'memory' && <MemoryView />}
          {active === 'documents' && <DocumentsView />}
          {active !== 'memory' && active !== 'documents' && (
            <p className="muted">
              This view is part of the V1 plan and is not yet implemented in this stage.
            </p>
          )}

          <HealthPanel health={health} onRefresh={() => void refreshHealth()} />
        </main>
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
