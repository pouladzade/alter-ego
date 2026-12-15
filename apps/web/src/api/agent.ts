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

export function fetchAgentSettings(): Promise<AgentSettings> {
  return getJson<AgentSettings>('/api/agent/settings');
}

export function updateAgentSettings(patch: Partial<AgentSettings>): Promise<AgentSettings> {
  return patchJson<AgentSettings>('/api/agent/settings', patch);
}

export function fetchAgentEvents(afterId?: number): Promise<AgentEvent[]> {
  const query = afterId === undefined ? '' : `?afterId=${afterId}`;
  return getJson<AgentEvent[]>(`/api/agent/events${query}`);
}

export function sendAgentChat(message: string): Promise<AgentEvent> {
  return postJson<AgentEvent>('/api/agent/chat', { message });
}
