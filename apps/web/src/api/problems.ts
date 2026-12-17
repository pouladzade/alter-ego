import type { PageProblem, ProblemView } from '@alter-ego/shared';
import { csrfHeaders, getJson, postJson } from './client';

export function fetchProblems(): Promise<ProblemView[]> {
  return getJson<ProblemView[]>('/api/problems');
}

export function markProblemsSeen(): Promise<ProblemView[]> {
  return postJson<ProblemView[]>('/api/problems/seen', {});
}

/** True when the server has it. Never throws, because it is called while something is broken. */
export async function sendProblem(problem: PageProblem): Promise<boolean> {
  try {
    const res = await fetch('/api/problems', {
      method: 'POST',
      headers: csrfHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(problem),
      credentials: 'same-origin',
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}
