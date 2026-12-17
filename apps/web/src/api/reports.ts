import { getJson, putJson } from './client';

export function fetchDesktopNotes(): Promise<{ on: boolean }> {
  return getJson<{ on: boolean }>('/api/reports/desktop');
}

export function setDesktopNotes(on: boolean): Promise<{ on: boolean }> {
  return putJson<{ on: boolean }>('/api/reports/desktop', { on });
}
