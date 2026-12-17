import type { ChangeScheduleInput, CreateScheduleInput, ScheduleView } from '@alter-ego/shared';
import { deleteJson, getJson, patchJson, postJson } from './client';

const base = '/api/schedules';

export function fetchSchedules(): Promise<ScheduleView[]> {
  return getJson<ScheduleView[]>(base);
}

export function createSchedule(order: CreateScheduleInput): Promise<ScheduleView> {
  return postJson<ScheduleView>(base, order);
}

export function changeSchedule(id: string, change: ChangeScheduleInput): Promise<ScheduleView> {
  return patchJson<ScheduleView>(`${base}/${encodeURIComponent(id)}`, change);
}

export function removeSchedule(id: string): Promise<ScheduleView[]> {
  return deleteJson<ScheduleView[]>(`${base}/${encodeURIComponent(id)}`);
}
