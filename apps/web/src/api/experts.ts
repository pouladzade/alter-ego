import type {
  ExpertCheck,
  ExpertFiles,
  ExpertSourceInput,
  ExpertTaskItem,
  ExpertPage,
  ExpertSummary,
  GeneralRules,
  LimitValues,
  ReportData,
  RoleDefinition,
  TaskCheck,
} from '@alter-ego/shared';
import { csrfHeaders, deleteJson, getJson, patchJson, postJson } from './client';

const base = '/api/experts';
const seg = encodeURIComponent;

/** The shared client has no PUT helper; this one sends the same headers. */
async function putJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'PUT',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const data = (await res.json()) as { message?: string };
      if (data.message) detail = `: ${data.message}`;
    } catch {
      // no readable body
    }
    throw new Error(`request failed (${res.status})${detail}`);
  }
  return (await res.json()) as T;
}

export function fetchExperts(): Promise<ExpertSummary[]> {
  return getJson<ExpertSummary[]>(base);
}

export function fetchExpertPage(id: string): Promise<ExpertPage> {
  return getJson<ExpertPage>(`${base}/${seg(id)}`);
}

/** Switch an expert on or off. */
export function switchExpert(id: string, on: boolean): Promise<ExpertPage> {
  return patchJson<ExpertPage>(`${base}/${seg(id)}`, { on });
}

export function saveExpertSettings(
  id: string,
  values: Record<string, unknown>,
): Promise<ExpertPage> {
  return putJson<ExpertPage>(`${base}/${seg(id)}/settings`, { values });
}

export function saveExpertLimit(
  id: string,
  effect: string,
  rule: LimitValues,
): Promise<ExpertPage> {
  return putJson<ExpertPage>(`${base}/${seg(id)}/limits/${seg(effect)}`, rule);
}

export function resetExpertLimit(id: string, effect: string): Promise<ExpertPage> {
  return deleteJson<ExpertPage>(`${base}/${seg(id)}/limits/${seg(effect)}`);
}

export function checkExpertTask(
  id: string,
  task: string,
  input: Record<string, unknown>,
): Promise<TaskCheck> {
  return postJson<TaskCheck>(`${base}/${seg(id)}/tasks/${seg(task)}/check`, { input });
}

export function startExpertTask(
  id: string,
  task: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  return postJson<unknown>(`${base}/${seg(id)}/tasks/${seg(task)}`, { input });
}

export function fetchExpertTasks(id: string): Promise<ExpertTaskItem[]> {
  return getJson<ExpertTaskItem[]>(`${base}/${seg(id)}/tasks`);
}

export function fetchExpertReport(id: string, report: string, month: string): Promise<ReportData> {
  return getJson<ReportData>(
    `${base}/${seg(id)}/reports/${seg(report)}?month=${encodeURIComponent(month)}`,
  );
}

/* ----------------------------- roles and rules ---------------------------- */

export function createRole(role: RoleDefinition): Promise<ExpertPage> {
  return postJson<ExpertPage>(base, role);
}

export function changeRole(id: string, role: RoleDefinition): Promise<ExpertPage> {
  return putJson<ExpertPage>(`${base}/${seg(id)}/role`, role);
}

export function removeRole(id: string): Promise<ExpertSummary[]> {
  return deleteJson<ExpertSummary[]>(`${base}/${seg(id)}/role`);
}

export function saveExpertRules(id: string, rules: string[]): Promise<ExpertPage> {
  return putJson<ExpertPage>(`${base}/${seg(id)}/rules`, { rules });
}

export function fetchGeneralRules(): Promise<GeneralRules> {
  return getJson<GeneralRules>('/api/rules');
}

export function saveGeneralRules(rules: string[]): Promise<GeneralRules> {
  return putJson<GeneralRules>('/api/rules', { rules });
}

/* ------------------------------ the expert file ---------------------------- */

export function fetchExpertFiles(id: string): Promise<ExpertFiles> {
  return getJson<ExpertFiles>(`${base}/${seg(id)}/files`);
}

/** What is in it and what is wrong with it; changes nothing. */
export function checkExpertFile(source: ExpertSourceInput, id?: string): Promise<ExpertCheck> {
  return postJson<ExpertCheck>(
    `${base}/files/check`,
    id === undefined ? { source } : { source, id },
  );
}

export function installExpert(source: ExpertSourceInput, accept: boolean): Promise<ExpertPage> {
  return postJson<ExpertPage>(`${base}/files`, { source, accept });
}

export function saveExpertFiles(
  id: string,
  source: ExpertSourceInput,
  accept: boolean,
): Promise<ExpertPage> {
  return putJson<ExpertPage>(`${base}/${seg(id)}/files`, { source, accept });
}

export function goBackExpert(id: string): Promise<ExpertPage> {
  return postJson<ExpertPage>(`${base}/${seg(id)}/back`, {});
}

export function copyExpert(id: string, name: string): Promise<ExpertPage> {
  return postJson<ExpertPage>(`${base}/${seg(id)}/copy`, { name });
}

export function removeExpert(id: string): Promise<ExpertSummary[]> {
  return deleteJson<ExpertSummary[]>(`${base}/${seg(id)}/files`);
}

/** The address of the packed `.expert` file. */
export function expertFileUrl(id: string): string {
  return `${base}/${seg(id)}/download`;
}
