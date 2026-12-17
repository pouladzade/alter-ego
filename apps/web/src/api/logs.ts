import type { LogPage, LogQuery, PageLog, PageLogEntry } from '@alter-ego/shared';
import { csrfHeaders, getJson } from './client';

export type LogQueryInput = Partial<Omit<LogQuery, 'source'>> & { source?: readonly string[] };

export function fetchLog(query: LogQueryInput): Promise<LogPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') continue;
    params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  return getJson<LogPage>(`/api/logs?${params.toString()}`);
}

/** True when the server has them. Never throws, because it is called while something is broken. */
export async function sendLog(
  page: string,
  kind: PageLog['kind'],
  entries: PageLogEntry[],
): Promise<boolean> {
  try {
    const res = await fetch('/api/logs', {
      method: 'POST',
      headers: csrfHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ page, kind, entries } satisfies PageLog),
      credentials: 'same-origin',
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}
