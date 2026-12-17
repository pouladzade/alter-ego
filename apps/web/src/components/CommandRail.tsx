import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { startRunner, stopRunner, updateAgentSettings } from '../api/agent';
import { useCore } from '../core/CoreContext';
import { LivingCore } from '../core/LivingCore';
import { hashForArea } from '../core/navigation';
import { Wordmark } from './Brand';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { ThemeControl } from './ThemeControl';

interface CommandRailProps {
  onSignOut: () => void;
}

type Pending = 'none' | 'autopilot' | 'run';

/**
 * Persistent command rail shown on every authenticated view: wordmark, the
 * small living core with the state in words, the autopilot switch with an
 * explicit On/Off label, and a Start/Stop button. Stop never asks for
 * confirmation and stays visible while a task runs. The five areas sit in the
 * navigation under the rail.
 */
export function CommandRail({ onSignOut }: CommandRailProps): JSX.Element {
  const { snapshot, runner, tasks, settings, refresh } = useCore();
  const [pending, setPending] = useState<Pending>('none');
  const [autopilotError, setAutopilotError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const paused = settings?.paused ?? true;
  const queued = (tasks ?? []).filter((task) => task.status === 'queued').length;
  const disconnected = runner === null;
  const running = runner !== null && runner.state !== 'idle';
  const stopping = runner?.state === 'stopping';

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
              <div className="menu-nav" role="group" aria-label="Appearance and account">
                <div className="menu-foot">
                  <ThemeControl />
                  <button type="button" className="menu-signout" onClick={onSignOut}>
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
          <a className="brand" href={hashForArea('work')} aria-label="alter-ego Agent board">
            <Wordmark className="brand-mark" />
          </a>
        </div>

        <div className="command-actions">
          <a className="presence" href={hashForArea('work')} data-mood={snapshot.mood}>
            <LivingCore mood={snapshot.mood} size="small" />
            <span className="presence-text">{snapshot.label}</span>
          </a>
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
