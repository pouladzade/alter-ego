import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import type { AgentSettings, AgentTask } from '@alter-ego/shared';
import {
  fetchAgentSettings,
  fetchAgentTasks,
  fetchRunner,
  startRunner,
  stopRunner,
  updateAgentSettings,
} from '../api/agent';
import type { RunnerStatus } from '../api/agent';
import type { Section } from '../sections';
import { Wordmark } from './Brand';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { ThemeControl } from './ThemeControl';

const POLL_MS = 3000;

interface CommandRailProps {
  active: string;
  sections: readonly Section[];
  onNavigate: (section: Section['id']) => void;
  onSignOut: () => void;
}

type Pending = 'none' | 'autopilot' | 'run';

/**
 * Persistent command rail shown on every authenticated view: wordmark, the
 * keyboard navigation menu, agent state, the autopilot switch with an explicit
 * On/Off label, and a Start/Stop button. Stop never asks for confirmation and
 * stays visible while a task runs.
 */
export function CommandRail({
  active,
  sections,
  onNavigate,
  onSignOut,
}: CommandRailProps): JSX.Element {
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [runner, setRunner] = useState<RunnerStatus | null>(null);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [pending, setPending] = useState<Pending>('none');
  const [autopilotError, setAutopilotError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [nextTasks, nextSettings, nextRunner] = await Promise.all([
        fetchAgentTasks(),
        fetchAgentSettings(),
        fetchRunner(),
      ]);
      setTasks(nextTasks);
      setSettings(nextSettings);
      setRunner(nextRunner);
    } catch {
      setRunner(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(poll);
  }, [refresh]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const paused = settings?.paused ?? true;
  const queued = tasks.filter((task) => task.status === 'queued').length;
  const disconnected = runner === null;
  const running = runner !== null && runner.state !== 'idle';
  const stopping = runner?.state === 'stopping';

  const stateText = disconnected
    ? 'Agent state unavailable'
    : stopping
      ? 'Stop requested'
      : running
        ? 'Agent running'
        : 'Agent idle';
  const stateIcon: IconName = disconnected
    ? 'warning'
    : stopping
      ? 'stop'
      : running
        ? 'running'
        : 'pause';
  const stateClass = disconnected || stopping || !running ? 'is-muted' : 'is-accent';

  const switchLabel =
    pending === 'autopilot' ? (paused ? 'Turning on...' : 'Turning off...') : paused ? 'Off' : 'On';

  const execDisabled =
    pending !== 'none' ||
    disconnected ||
    stopping ||
    (runner?.state === 'idle' && (paused || queued === 0));
  const execLabel = stopping ? 'Stop requested' : running ? 'Stop' : 'Start';
  const execIcon: IconName = running ? 'stop' : 'play';

  const onToggleAutopilot = async () => {
    if (!settings || pending !== 'none') return;
    setPending('autopilot');
    setAutopilotError(null);
    const lastConfirmed = settings.paused ? 'Off' : 'On';
    try {
      await updateAgentSettings({ paused: !settings.paused });
      await refresh();
    } catch {
      setAutopilotError(`Autopilot could not be changed. Last confirmed: ${lastConfirmed}.`);
    } finally {
      setPending('none');
    }
  };

  const onExecution = async () => {
    if (pending !== 'none' || disconnected || runner === null) return;
    setPending('run');
    try {
      if (runner.state === 'idle') {
        await startRunner();
      } else {
        await stopRunner();
      }
      await refresh();
    } finally {
      setPending('none');
    }
  };

  return (
    <header className="command">
      <div className="command-inner">
        <div className="command-left">
          <div className="menu">
            <button
              type="button"
              className="menu-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name="menu" />
              <span className="menu-trigger-label">Menu</span>
            </button>
            {menuOpen && (
              <nav className="menu-nav" aria-label="Main navigation">
                {sections.map((section) => (
                  <a
                    key={section.id}
                    href={`#section-${section.id}`}
                    aria-current={active === section.id ? 'page' : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      setMenuOpen(false);
                      onNavigate(section.id);
                    }}
                  >
                    {section.label}
                  </a>
                ))}
                <div className="menu-foot">
                  <ThemeControl />
                  <button type="button" className="menu-signout" onClick={onSignOut}>
                    Sign out
                  </button>
                </div>
              </nav>
            )}
          </div>
          <a
            className="brand"
            href="#agent"
            aria-label="alter-ego Agent board"
            onClick={(event) => {
              event.preventDefault();
              onNavigate('agent');
            }}
          >
            <Wordmark className="brand-mark" />
          </a>
        </div>

        <div className="command-actions">
          <div className={`agent-state ${stateClass}`}>
            <Icon name={stateIcon} size="sm" />
            <span>{stateText}</span>
          </div>
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={!paused}
            disabled={settings === null || pending !== 'none'}
            onClick={() => void onToggleAutopilot()}
          >
            <Icon name="autopilot" size="sm" />
            <span>Autopilot</span>
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
            <strong className="switch-value">{switchLabel}</strong>
          </button>
          <button
            type="button"
            className={`btn ${running || stopping ? 'danger' : 'primary'} execution-button`}
            disabled={execDisabled}
            onClick={() => void onExecution()}
          >
            <Icon name={execIcon} size="sm" />
            <span>{execLabel}</span>
          </button>
        </div>
      </div>
      {autopilotError && (
        <p className="command-error" role="alert">
          {autopilotError}
        </p>
      )}
    </header>
  );
}
