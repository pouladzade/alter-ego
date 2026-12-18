import type { AgentEvent, AgentSettings, AgentTask, CreateAgentTaskInput } from '@alter-ego/shared';
import { getJson, patchJson, postJson } from './client';

export function fetchAgentTasks(): Promise<AgentTask[]> {
  return getJson<AgentTask[]>('/api/agent/tasks');
}

export function createAgentTask(input: CreateAgentTaskInput): Promise<AgentTask> {
  return postJson<AgentTask>('/api/agent/tasks', input);
}

export function cancelAgentTask(id: string): Promise<AgentTask> {
  return postJson<AgentTask>(`/api/agent/tasks/${id}/cancel`, {});
}

/** The owner allows one task that a rule holds until they say OK. */
export function approveAgentTask(id: string): Promise<AgentTask> {
  return postJson<AgentTask>(`/api/agent/tasks/${id}/approve`, {});
}

/** The owner's answer to a question of a running task; the agent gives exactly these words. */
export function answerAgentQuestion(id: string, answer: string): Promise<AgentTask> {
  return postJson<AgentTask>(`/api/agent/tasks/${id}/question/answer`, { answer });
}

/** The owner sees the question (typing false) or starts writing the answer (typing true). */
export function holdAgentQuestion(id: string, typing: boolean): Promise<AgentTask> {
  return postJson<AgentTask>(`/api/agent/tasks/${id}/question/hold`, { typing });
}

/** The owner does not answer: the task sends nothing and ends. */
export function declineAgentQuestion(id: string): Promise<AgentTask> {
  return postJson<AgentTask>(`/api/agent/tasks/${id}/question/decline`, {});
}

/** The owner checked an unclear result and says whether it was sent. */
export function settleAgentTask(id: string, sent: boolean): Promise<AgentTask> {
  return postJson<AgentTask>(`/api/agent/tasks/${id}/settle`, { sent });
}

export function fetchAgentSettings(): Promise<AgentSettings> {
  return getJson<AgentSettings>('/api/agent/settings');
}

export function updateAgentSettings(patch: Partial<AgentSettings>): Promise<AgentSettings> {
  return patchJson<AgentSettings>('/api/agent/settings', patch);
}

export function fetchAgentEvents(
  afterId?: number,
  options?: { taskId?: string; limit?: number },
): Promise<AgentEvent[]> {
  const params = new URLSearchParams();
  if (afterId !== undefined) {
    params.set('afterId', String(afterId));
  }
  if (options?.taskId !== undefined) {
    params.set('taskId', options.taskId);
  }
  if (options?.limit !== undefined) {
    params.set('limit', String(options.limit));
  }
  const query = params.toString();
  return getJson<AgentEvent[]>(query === '' ? '/api/agent/events' : `/api/agent/events?${query}`);
}

export function sendAgentChat(message: string, via?: 'typed' | 'voice'): Promise<AgentEvent> {
  return postJson<AgentEvent>('/api/agent/chat', via ? { message, via } : { message });
}

/** Starts a new conversation: the clone forgets the chat so far, its memory stays. */
export function startNewConversation(): Promise<AgentEvent> {
  return postJson<AgentEvent>('/api/agent/chat/new', {});
}

export interface RunnerStatus {
  state: 'idle' | 'running' | 'stopping';
  taskId: string | null;
  /** It does only what a schedule planned; everything else in the queue keeps waiting. */
  onlyPlanned?: true;
  /** It rests between two tasks and goes on by itself at `until`. */
  resting?: { why: 'pause' | 'break' | 'subscription'; until: string };
}

export function fetchRunner(): Promise<RunnerStatus> {
  return getJson<RunnerStatus>('/api/agent/runner');
}

export function startRunner(): Promise<RunnerStatus> {
  return postJson<RunnerStatus>('/api/agent/runner/start', {});
}

export function stopRunner(): Promise<RunnerStatus> {
  return postJson<RunnerStatus>('/api/agent/runner/stop', {});
}

export function importAgentProfile(text: string): Promise<AgentSettings> {
  return postJson<AgentSettings>('/api/agent/profile/import', { text });
}
