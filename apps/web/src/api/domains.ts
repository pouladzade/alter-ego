import type {
  ActivityItem,
  Approval,
  Case,
  CaseEvent,
  CreateCaseInput,
  CreateDraftInput,
  CreateGoalInput,
  Draft,
  Goal,
  Question,
  ReviseDraftInput,
  WorkflowCheckpoint,
  WorkflowRun,
  WorkflowStep,
} from '@alter-ego/shared';
import { getJson, postJson } from './client';

export function listGoals(): Promise<Goal[]> {
  return getJson<Goal[]>('/api/domains/goals');
}

export function createGoal(input: CreateGoalInput): Promise<Goal> {
  return postJson<Goal>('/api/domains/goals', input);
}

export function setGoalState(
  id: string,
  state: 'paused' | 'completed' | 'abandoned' | 'active',
): Promise<Goal> {
  return postJson<Goal>(`/api/domains/goals/${id}/state`, { state });
}

export function listCases(): Promise<Case[]> {
  return getJson<Case[]>('/api/domains/cases');
}

export function createCase(input: CreateCaseInput): Promise<Case> {
  return postJson<Case>('/api/domains/cases', input);
}

export function transitionCase(id: string, state: string): Promise<Case> {
  return postJson<Case>(`/api/domains/cases/${id}/transition`, { state });
}

export function listCaseEvents(id: string): Promise<CaseEvent[]> {
  return getJson<CaseEvent[]>(`/api/domains/cases/${id}/events`);
}

export function listDrafts(caseId?: string): Promise<Draft[]> {
  const qs = caseId ? `?caseId=${encodeURIComponent(caseId)}` : '';
  return getJson<Draft[]>(`/api/domains/drafts${qs}`);
}

export function createDraft(caseId: string, input: CreateDraftInput): Promise<Draft> {
  return postJson<Draft>(`/api/domains/cases/${caseId}/drafts`, input);
}

export function reviseDraft(id: string, input: ReviseDraftInput): Promise<Draft> {
  return postJson<Draft>(`/api/domains/drafts/${id}/revise`, input);
}

export function submitDraft(id: string): Promise<Draft> {
  return postJson<Draft>(`/api/domains/drafts/${id}/submit`, {});
}

export function decideApproval(id: string, decision: 'approved' | 'rejected'): Promise<Approval> {
  return postJson<Approval>(`/api/domains/approvals/${id}/decide`, { decision });
}

export function revokeApproval(id: string, reason: string): Promise<Approval> {
  return postJson<Approval>(`/api/domains/approvals/${id}/revoke`, { reason });
}

export function listRuns(): Promise<WorkflowRun[]> {
  return getJson<WorkflowRun[]>('/api/domains/runs');
}

export function startRun(input: {
  caseId?: string | null;
  definitionKey: string;
  definitionVersion: number;
}): Promise<WorkflowRun> {
  return postJson<WorkflowRun>('/api/domains/runs', input);
}

export function addStep(runId: string, kind: string): Promise<WorkflowStep> {
  return postJson<WorkflowStep>(`/api/domains/runs/${runId}/steps`, { kind });
}

export function completeStep(stepId: string): Promise<WorkflowStep> {
  return postJson<WorkflowStep>(`/api/domains/steps/${stepId}/complete`, {});
}

export function checkpoint(
  runId: string,
  input: { kind: string; payload: Record<string, unknown>; stepId?: string | null },
): Promise<WorkflowCheckpoint> {
  return postJson<WorkflowCheckpoint>(`/api/domains/runs/${runId}/checkpoint`, input);
}

export function resumeRun(
  runId: string,
): Promise<{ run: WorkflowRun; checkpoint: WorkflowCheckpoint | null }> {
  return postJson<{ run: WorkflowRun; checkpoint: WorkflowCheckpoint | null }>(
    `/api/domains/runs/${runId}/resume`,
    {},
  );
}

export function listQuestions(caseId?: string): Promise<Question[]> {
  const qs = caseId ? `?caseId=${encodeURIComponent(caseId)}` : '';
  return getJson<Question[]>(`/api/domains/questions${qs}`);
}

export function askQuestion(caseId: string, prompt: string): Promise<Question> {
  return postJson<Question>(`/api/domains/cases/${caseId}/questions`, { prompt });
}

export function answerQuestion(id: string, answer: string): Promise<Question> {
  return postJson<Question>(`/api/domains/questions/${id}/answer`, { answer });
}

export function listActivity(limit = 200): Promise<ActivityItem[]> {
  return getJson<ActivityItem[]>(`/api/domains/activity?limit=${limit}`);
}
