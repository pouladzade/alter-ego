import type { AgentEvent, AgentTask } from '@alter-ego/shared';
import type { RunnerStatus } from '../api/agent';
import { askingTasks, questionTasks } from './taskAttention';
import { freshStart } from './conversation';
import { AREAS, areaForScreen, type AreaId } from '../core/navigation';

/** The screens a tool can point at. */
export const DOMAINS = ['memory', 'documents', 'cases', 'experts', 'tasks'] as const;

export type Domain = (typeof DOMAINS)[number];

export type CortexStateKind =
  'idle' | 'running' | 'tool-call' | 'tool-result' | 'error' | 'stopping' | 'disconnected';

export interface CortexSnapshot {
  kind: CortexStateKind;
  /** The screen the tool belongs to, when one exists. */
  domain: Domain | null;
  /** The last significant event text (tool name / result / error). */
  detail: string;
}

/**
 * Tool names to screens. Only the central assistant's tools and the
 * browser agent's Playwright tools are known; anything else lights nothing.
 */
const TOOL_DOMAINS: Readonly<Record<string, Domain>> = {
  get_profile: 'memory',
  update_profile: 'memory',
  memory_facts: 'memory',
  memory_search: 'memory',
  memory_add_fact: 'memory',
  memory_correct_fact: 'memory',
  memory_withdraw_fact: 'memory',
  documents_list: 'documents',
  goals_list: 'cases',
  cases_list: 'cases',
  list_tasks: 'tasks',
  add_task: 'tasks',
  cancel_task: 'tasks',
  runner_status: 'tasks',
  start_runner: 'tasks',
  stop_runner: 'tasks',
  get_settings: 'tasks',
  update_settings: 'tasks',
  recent_events: 'tasks',
  list_problems: 'tasks',
  when_done: 'tasks',
  tell_browser_agent: 'tasks',
};

const BROWSER_WORDS: ReadonlyArray<readonly [readonly string[], string]> = [
  [['navigate', 'open', 'tabs', 'tab', 'goto', 'back'], 'Opening a page'],
  [['click', 'hover', 'drag', 'drop'], 'Clicking'],
  [
    ['type', 'fill', 'form', 'select', 'option', 'press', 'key', 'upload', 'dialog'],
    'Filling in a form',
  ],
  [
    ['snapshot', 'screenshot', 'evaluate', 'wait', 'console', 'network', 'find', 'read'],
    'Reading the page',
  ],
];

const TOOL_WORDS: Readonly<Record<string, string>> = {
  get_profile: 'Looking in memory',
  update_profile: 'Updating memory',
  memory_facts: 'Looking in memory',
  memory_search: 'Looking in memory',
  memory_add_fact: 'Updating memory',
  memory_correct_fact: 'Updating memory',
  memory_withdraw_fact: 'Updating memory',
  documents_list: 'Looking through documents',
  goals_list: 'Looking through cases',
  cases_list: 'Looking through cases',
  list_tasks: 'Checking the task list',
  add_task: 'Adding a task',
  cancel_task: 'Cancelling a task',
  runner_status: 'Checking the agent',
  start_runner: 'Starting the agent',
  stop_runner: 'Stopping the agent',
  get_settings: 'Checking the settings',
  update_settings: 'Changing the settings',
  recent_events: 'Reading recent activity',
  list_problems: 'Looking for problems',
  when_done: 'Planning the next step',
  tell_browser_agent: 'Passing on a message',
};

/** A recorded tool name in plain words for the owner; "Using a tool" when unknown. */
export function toolWords(name: string): string {
  const lower = name.trim().toLowerCase();
  if (lower === '') return 'Using a tool';
  const known = TOOL_WORDS[lower];
  if (known !== undefined) return known;
  const browser = /(?:^|__)browser_(.+)$/.exec(lower);
  if (browser !== null && lower.startsWith('playwright__')) {
    const tokens = (browser[1] ?? '').split('_');
    const hit = BROWSER_WORDS.find(([words]) => tokens.some((token) => words.includes(token)));
    if (hit !== undefined) return hit[1];
  }
  return 'Using a tool';
}

/** Maps a recorded tool name to its screen, or null when unknown. */
export function domainForTool(name: string): Domain | null {
  const trimmed = name.trim();
  if (trimmed === '') {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('playwright__')) {
    return 'experts';
  }
  return TOOL_DOMAINS[lower] ?? null;
}

/**
 * Turns the live event feed and runner status into a single Cortex state.
 *
 * - No runner status available => disconnected.
 * - `stopping` / `idle` win directly (no pathway is ever synthesised).
 * - While running, the most recent event decides the state: a tool call lights
 *   a pathway toward the mapped domain, a tool result shows the return trace,
 *   and an error keeps a marker on the last tool's domain. Unknown tools clear
 *   the pathway, so tool traffic without a known domain animates nothing.
 */
export function cortexState(
  events: readonly AgentEvent[],
  runner: RunnerStatus | null,
): CortexSnapshot {
  if (runner === null) {
    return { kind: 'disconnected', domain: null, detail: '' };
  }
  if (runner.state === 'stopping') {
    return { kind: 'stopping', domain: null, detail: '' };
  }
  if (runner.state === 'idle' || runner.resting) {
    return { kind: 'idle', domain: null, detail: '' };
  }

  const scoped =
    runner.taskId === null ? events : events.filter((event) => event.taskId === runner.taskId);

  let domain: Domain | null = null;
  let kind: CortexStateKind = 'running';
  let detail = '';
  for (const event of scoped) {
    if (event.type === 'tool') {
      domain = domainForTool(event.text);
      kind = 'tool-call';
      detail = event.text;
    } else if (event.type === 'tool_result') {
      kind = 'tool-result';
      detail = event.text;
    } else if (event.type === 'error') {
      kind = 'error';
      detail = event.text;
    }
  }
  return { kind, domain, detail };
}

/* -------------------------------------------------------------------------- */
/* The living core: one state for the whole app                               */
/* -------------------------------------------------------------------------- */

export type CoreMood =
  'ready' | 'listening' | 'thinking' | 'working' | 'speaking' | 'needs' | 'problem' | 'offline';

export const MOOD_LABELS: Readonly<Record<CoreMood, string>> = {
  ready: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  working: 'Working',
  speaking: 'Speaking',
  needs: 'Needs you',
  problem: 'Problem',
  offline: 'Not connected',
};

/** A message to the central agent that has no answer yet counts as thinking for this long. */
export const REPLY_WAIT_MS = 90_000;
/** A failed task keeps the core on "Problem" for this long. */
export const FAILURE_WINDOW_MS = 15 * 60_000;

export interface CoreInput {
  events: readonly AgentEvent[];
  /** Null when the local service does not answer. */
  runner: RunnerStatus | null;
  /** Null until the list of tasks has been read. */
  tasks: readonly AgentTask[] | null;
  /** Approvals that wait for a decision; null when unknown. */
  pendingApprovals: number | null;
  /** Why the agent stopped itself (a site warning, for example); null when it did not. */
  stoppedReason: string | null;
  /** The expert whose task runs; null when none does. */
  worker: string | null;
  /** What the voice code is doing: the microphone is recording, or a reply is read aloud. */
  voice: 'listening' | 'speaking' | null;
  /** Current time in milliseconds. */
  now: number;
}

export interface CoreSnapshot {
  mood: CoreMood;
  /** The state in words; always shown next to the core. */
  label: string;
  /** What happens right now, or why. */
  detail: string;
  /** The area that contains the screen of the tool in use; null when none lights. */
  pathwayArea: AreaId | null;
  /** The pathway of the current tool call. */
  tool: CortexSnapshot;
  /** The latest tool of the run in plain words; null when there is none. */
  toolWords: string | null;
  /** Things that wait for the owner; null when it cannot be known. */
  waiting: number | null;
}

const REST_LABELS = {
  pause: 'Short pause',
  break: 'On a break',
  subscription: 'Subscription used up',
} as const;

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Tasks whose outgoing action may or may not have happened and wait for the owner's answer. */
export function unclearTasks(tasks: readonly AgentTask[] | null): number {
  return tasks === null ? 0 : tasks.filter((task) => task.effectState === 'unknown').length;
}

/** Tasks a rule holds until the owner says OK. */
export function askingCount(tasks: readonly AgentTask[] | null): number {
  return askingTasks(tasks).length + questionTasks(tasks).length;
}

/** The newest finished task, if it failed recently. */
function recentFailure(
  tasks: readonly AgentTask[],
  now: number,
  /** When the owner last started a new conversation: what failed before it is behind them. */
  startedOver = -Infinity,
): AgentTask | null {
  let newest: AgentTask | null = null;
  let newestAt = -Infinity;
  for (const task of tasks) {
    if (task.finishedAt === null) continue;
    const at = Date.parse(task.finishedAt);
    if (Number.isFinite(at) && at > newestAt) {
      newest = task;
      newestAt = at;
    }
  }
  if (newest === null || newest.status !== 'failed') return null;
  return now - newestAt <= FAILURE_WINDOW_MS && newestAt > startedOver ? newest : null;
}

function waitingDetail(approvals: number, unclear: number, asking: number): string {
  const parts: string[] = [];
  if (approvals > 0) parts.push(plural(approvals, 'approval', 'approvals'));
  if (unclear > 0) parts.push(plural(unclear, 'unclear result', 'unclear results'));
  if (asking > 0) parts.push(plural(asking, 'task to allow', 'tasks to allow'));
  return `Waiting for you: ${parts.join(' and ')}.`;
}

/**
 * Derives the state of the living core from what the app already knows.
 * Every state has a real cause; a state the app cannot know is never shown.
 * Order: no service, voice, a run in progress, then the things that wait.
 */
export function coreState(input: CoreInput): CoreSnapshot {
  const tool = cortexState(input.events, input.runner);
  const pathwayArea =
    (tool.kind === 'tool-call' || tool.kind === 'tool-result') && tool.domain !== null
      ? areaForScreen(tool.domain)
      : null;
  const approvals = input.pendingApprovals;
  const unclear = unclearTasks(input.tasks);
  const waiting =
    approvals === null && input.tasks === null
      ? null
      : (approvals ?? 0) + unclear + askingCount(input.tasks);
  const scoped =
    input.runner?.taskId == null
      ? input.events
      : input.events.filter((event) => event.taskId === input.runner?.taskId);
  const lastTool = [...scoped].reverse().find((event) => event.type === 'tool');
  const words = lastTool === undefined ? null : toolWords(lastTool.text);
  const make = (
    mood: CoreMood,
    detail: string,
    label: string = MOOD_LABELS[mood],
  ): CoreSnapshot => ({
    mood,
    label,
    detail,
    pathwayArea,
    tool,
    toolWords: words,
    waiting,
  });

  if (input.runner === null) {
    return make('offline', 'The local service does not answer.');
  }
  if (input.voice === 'listening') return make('listening', 'The microphone is on.');
  if (input.voice === 'speaking') return make('speaking', 'A reply is read aloud.');

  // A question waits only seconds, so it comes before anything the run is doing.
  if (questionTasks(input.tasks).length > 0) {
    return make('needs', 'Someone asks a question only you answer.', 'Asks you');
  }
  if (input.runner.state === 'stopping') {
    return make('working', 'Waiting for the browser step to finish.', 'Stop requested');
  }
  if (input.runner.resting) {
    const { why, until } = input.runner.resting;
    return make('ready', `Goes on by itself at ${clockTime(until)}.`, REST_LABELS[why]);
  }
  if (input.runner.state === 'running') {
    if (tool.kind === 'error') return make('problem', tool.detail);
    if (tool.kind === 'tool-call') {
      const area = pathwayArea === null ? null : AREAS.find((a) => a.id === pathwayArea);
      const who = input.worker ?? area?.label;
      return make('working', who ? `${who} · ${words ?? ''}` : (words ?? ''));
    }
    return make('thinking', 'Deciding the next step.');
  }

  // Idle from here on.
  const lastTalk = [...input.events]
    .reverse()
    .find((event) => ['owner', 'assistant', 'error'].includes(event.type));
  if (lastTalk?.type === 'owner') {
    const age = input.now - Date.parse(lastTalk.at);
    if (age >= 0 && age <= REPLY_WAIT_MS) return make('thinking', 'Working on your message.');
  }
  if (input.tasks !== null) {
    const mark = input.events.find((event) => event.id === freshStart(input.events));
    const failed = recentFailure(input.tasks, input.now, mark ? Date.parse(mark.at) : -Infinity);
    if (failed !== null) return make('problem', failed.error ?? 'A task failed.');
  }
  if (input.stoppedReason !== null) return make('problem', `Stopped: ${input.stoppedReason}`);
  if (waiting !== null && waiting > 0)
    return make('needs', waitingDetail(approvals ?? 0, unclear, askingCount(input.tasks)));
  const queued = (input.tasks ?? []).filter((task) => task.status === 'queued').length;
  if (queued > 0) {
    return make(
      'ready',
      `${plural(queued, 'task waits', 'tasks wait')}. Press Start when you are ready.`,
    );
  }
  return make('ready', 'Connected, nothing to do.');
}
