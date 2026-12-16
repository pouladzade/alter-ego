import type { AgentEvent } from '@alter-ego/shared';
import type { RunnerStatus } from '../api/agent';

/** The eight orbit destinations, in the angular order the board renders them. */
export const DOMAINS = [
  'memory',
  'documents',
  'cases',
  'mail-jobs',
  'approvals',
  'grants',
  'activity',
  'chat',
] as const;

export type Domain = (typeof DOMAINS)[number];

export const DOMAIN_LABELS: Record<Domain, string> = {
  memory: 'Memory',
  documents: 'Documents',
  cases: 'Cases',
  'mail-jobs': 'Mail & Jobs',
  approvals: 'Approvals',
  grants: 'Grants',
  activity: 'Activity',
  chat: 'Chat',
};

export type CortexStateKind =
  'idle' | 'running' | 'tool-call' | 'tool-result' | 'error' | 'stopping' | 'disconnected';

export interface CortexSnapshot {
  kind: CortexStateKind;
  /** The orbit destination a pathway points at, when one exists. */
  domain: Domain | null;
  /** The last significant event text (tool name / result / error). */
  detail: string;
}

/**
 * Tool names to orbit domains. Only the central assistant's tools and the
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
  list_tasks: 'activity',
  add_task: 'activity',
  cancel_task: 'activity',
  runner_status: 'activity',
  start_runner: 'activity',
  stop_runner: 'activity',
  get_settings: 'activity',
  update_settings: 'activity',
  recent_events: 'activity',
  tell_browser_agent: 'chat',
};

/** Maps a recorded tool name to its orbit domain, or null when unknown. */
export function domainForTool(name: string): Domain | null {
  const trimmed = name.trim();
  if (trimmed === '') {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('playwright__')) {
    return 'mail-jobs';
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
  if (runner.state === 'idle') {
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
