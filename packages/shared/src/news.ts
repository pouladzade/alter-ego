import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* News: what a check found that the owner has not seen before                */
/* Specification: docs/29-checks-and-connectors.md, Part 1.                    */
/* -------------------------------------------------------------------------- */

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'a time looks like 09:00');

/** Quiet hours: news found inside them is shown only from their end. */
export const quietHoursSchema = z.strictObject({
  from: timeOfDay,
  to: timeOfDay,
});
export type QuietHours = z.infer<typeof quietHoursSchema>;

/** PUT /api/news/quiet-hours. `null` means no quiet hours. */
export const quietHoursSettingSchema = quietHoursSchema.nullable();
export type QuietHoursSetting = z.infer<typeof quietHoursSettingSchema>;

/** What holds when the owner never changed it. */
export const DEFAULT_QUIET_HOURS: QuietHours = { from: '22:00', to: '07:00' };

/** One item on the Home panel. Its text is drawn as text, from outside the app. */
export const newsItemSchema = z.object({
  id: z.string(),
  expertId: z.string(),
  expertName: z.string(),
  title: z.string(),
  line: z.string(),
  address: z.string(),
  foundAt: z.string(),
});
export type NewsItem = z.infer<typeof newsItemSchema>;

/** One schedule that has `news`: how its last check went. */
export const checkStateSchema = z.object({
  scheduleId: z.string(),
  expertId: z.string(),
  expertName: z.string(),
  taskId: z.string(),
  taskTitle: z.string(),
  lastRunAt: z.string().nullable(),
  lastFailed: z.boolean(),
  missed: z.boolean(),
});
export type CheckState = z.infer<typeof checkStateSchema>;

/** GET /api/news */
export const newsViewSchema = z.object({
  items: z.array(newsItemSchema),
  checks: z.array(checkStateSchema),
});
export type NewsView = z.infer<typeof newsViewSchema>;
