import type { HealthReport } from '@alter-ego/shared';

/** Fetches the live health report from the application API. */
export async function fetchHealth(): Promise<HealthReport> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error(`health request failed: ${res.status}`);
  }
  return (await res.json()) as HealthReport;
}
