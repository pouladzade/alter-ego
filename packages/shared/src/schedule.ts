import { z } from 'zod';
import type { AgentTaskStatus } from './agent';
import type { ExpertField } from './expert';

/** Most schedules the owner can have. */
export const MAX_SCHEDULES = 50;

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time looks like 09:00');

/** When something happens, in the local time of the computer the app runs on. */
export const scheduleWhenSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('weekly'),
    days: z.array(z.enum(WEEKDAYS)).min(1).max(7),
    time: timeOfDay,
  }),
  z.strictObject({ kind: z.literal('hours'), every: z.number().int().min(1).max(168) }),
  z.strictObject({ kind: z.literal('once'), date: z.iso.date(), time: timeOfDay }),
]);
export type ScheduleWhen = z.infer<typeof scheduleWhenSchema>;

/** POST /api/schedules */
export const createScheduleInputSchema = z.strictObject({
  expert: z.string().min(1).max(64),
  task: z.string().min(1).max(64),
  input: z.record(z.string(), z.unknown()),
  when: scheduleWhenSchema,
});
export type CreateScheduleInput = z.infer<typeof createScheduleInputSchema>;

/** PATCH /api/schedules/:id */
export const changeScheduleInputSchema = z
  .strictObject({
    input: z.record(z.string(), z.unknown()).optional(),
    when: scheduleWhenSchema.optional(),
    on: z.boolean().optional(),
  })
  .refine((change) => Object.values(change).some((v) => v !== undefined), 'nothing to change');
export type ChangeScheduleInput = z.infer<typeof changeScheduleInputSchema>;

/** GET /api/schedules: one thing an expert does by itself at set times. */
export interface ScheduleView {
  id: string;
  expert: string;
  expertName: string;
  task: string;
  taskTitle: string;
  /** The form of the task; null when its expert is gone. */
  form: ExpertField | null;
  input: Record<string, unknown>;
  when: ScheduleWhen;
  /** `when` in words: "Every weekday at 09:00". */
  sentence: string;
  on: boolean;
  /** Null when it is off or over. */
  nextAt: string | null;
  lastAt: string | null;
  /** Why the last time did not start, if so. */
  lastNote: string | null;
  lastTask: { id: string; status: AgentTaskStatus } | null;
  /** Why it cannot start right now, if so. */
  blocked: string | null;
}
