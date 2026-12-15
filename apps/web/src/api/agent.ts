import type { AgentSettings, AgentTask, CreateAgentTaskInput } from '@alter-ego/shared';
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
