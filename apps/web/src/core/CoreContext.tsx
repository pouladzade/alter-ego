import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { JSX, ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import type { AgentEvent, AgentSettings, AgentTask, ExpertSummary } from '@alter-ego/shared';
import { fetchAgentSettings, fetchAgentTasks, fetchRunner, stopRunner } from '../api/agent';
import type { RunnerStatus } from '../api/agent';
import { fetchExperts } from '../api/experts';
import { listApprovals } from '../api/authority';
import { coreState } from '../components/cortexState';
import type { CoreSnapshot } from '../components/cortexState';
import { useAgentEvents } from '../components/useAgentEvents';
import { browserDeps, MessageReader } from '../voice/messageReader';
import { desktop, lookOf } from './desktop';
import { useUnreadTitle } from './unread';
import { getVoiceMode, subscribeVoice } from './voiceActivity';

const POLL_MS = 3000;
const CLOCK_MS = 5000;

export interface CoreContextValue {
  snapshot: CoreSnapshot;
  events: AgentEvent[];
  streaming: boolean;
  feedError: string | null;
  runner: RunnerStatus | null;
  /** Null until the first successful read. */
  tasks: AgentTask[] | null;
  settings: AgentSettings | null;
  /** The installed experts; null until the first successful read. */
  experts: ExpertSummary[] | null;
  /** Why the last read failed; null when it worked. */
  error: string | null;
  /** The shared clock (ms), for coarse reloads such as the news panel. */
  now: number;
  /** Why the last message could not be read aloud, or null. */
  readingError: string | null;
  /** Resolves when everything the clone said until now has been read aloud. */
  allRead: () => Promise<void>;
  /** Reads runner, tasks, settings and approvals again now. */
  refresh: () => Promise<void>;
}

const CoreContext = createContext<CoreContextValue | null>(null);

/**
 * Reads what the core needs once, for the whole app: the event feed, the
 * runner, the tasks, the settings and the pending approvals. Every page and
 * the header share the one resulting state.
 */
export function CoreProvider({ children }: { children: ReactNode }): JSX.Element {
  const feed = useAgentEvents();
  useUnreadTitle(feed.events);
  const [readingError, setReadingError] = useState<string | null>(null);
  const [reader] = useState(() => new MessageReader(browserDeps, setReadingError));
  useEffect(() => reader.take(feed.events), [reader, feed.events]);
  const allRead = useCallback(() => reader.finished(), [reader]);
  const [runner, setRunner] = useState<RunnerStatus | null>(null);
  const [tasks, setTasks] = useState<AgentTask[] | null>(null);
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [experts, setExperts] = useState<ExpertSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const voiceMode = useSyncExternalStore(subscribeVoice, getVoiceMode);

  const refresh = useCallback(async () => {
    try {
      const [nextTasks, nextSettings, nextRunner, nextExperts] = await Promise.all([
        fetchAgentTasks(),
        fetchAgentSettings(),
        fetchRunner(),
        fetchExperts(),
      ]);
      setTasks(nextTasks);
      setSettings(nextSettings);
      setRunner(nextRunner);
      setExperts(nextExperts);
      setError(null);
    } catch (err) {
      setRunner(null);
      setError(err instanceof Error ? err.message : String(err));
    }
    try {
      const list = await listApprovals();
      setApprovals(list.filter((a) => a.decision === 'pending' && a.revokedAt === null).length);
    } catch {
      setApprovals(null);
    }
  }, []);

  // A question waits only seconds: read the tasks as soon as one is asked, not at the next poll.
  const lastAsked = [...feed.events].reverse().find((e) => e.data?.['question'] !== undefined)?.id;
  useEffect(() => {
    if (lastAsked !== undefined) void refresh();
  }, [lastAsked, refresh]);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [refresh]);

  const snapshot = useMemo(
    () =>
      coreState({
        events: feed.events,
        runner,
        tasks,
        pendingApprovals: approvals,
        stoppedReason: settings?.paused === true ? settings.pausedReason : null,
        worker: experts?.find((expert) => expert.running > 0)?.name ?? null,
        voice: voiceMode === 'off' ? null : voiceMode,
        now,
      }),
    [feed.events, runner, tasks, approvals, settings, experts, voiceMode, now],
  );

  const { mood, label } = snapshot;
  const canStop = runner?.state === 'running';
  useEffect(() => {
    desktop?.report({ look: lookOf(mood), label, canStop, voice: voiceMode !== 'off' });
  }, [mood, label, canStop, voiceMode]);
  useEffect(
    () => desktop?.on('stop', () => void stopRunner().then(refresh, () => refresh())),
    [refresh],
  );

  const value = useMemo<CoreContextValue>(
    () => ({
      snapshot,
      events: feed.events,
      streaming: feed.streaming,
      feedError: feed.error,
      runner,
      tasks,
      settings,
      experts,
      error,
      now,
      readingError,
      allRead,
      refresh,
    }),
    [
      snapshot,
      feed.events,
      feed.streaming,
      feed.error,
      runner,
      tasks,
      settings,
      experts,
      error,
      now,
      readingError,
      allRead,
      refresh,
    ],
  );

  return <CoreContext.Provider value={value}>{children}</CoreContext.Provider>;
}

/** The shared core state; only valid inside the provider. */
export function useCore(): CoreContextValue {
  const value = useContext(CoreContext);
  if (value === null) throw new Error('useCore needs a CoreProvider');
  return value;
}
