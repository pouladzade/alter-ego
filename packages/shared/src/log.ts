import { z } from 'zod';

/*
 * The system log: what the server, the pages, the window, the local programs and the work of
 * the experts did and noticed, in one timeline. It stays on the owner's computer.
 */

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** `program`: a local program the app runs, such as the speaking voice. */
export const LOG_SOURCES = ['server', 'page', 'window', 'agent', 'program'] as const;
export type LogSource = (typeof LOG_SOURCES)[number];

export interface LogEntry {
  at: string;
  level: LogLevel;
  source: LogSource;
  /** The part of the app, such as `http`, `voice` or `task`. */
  area: string;
  message: string;
  data?: Record<string, unknown> | undefined;
  /** How long it took. */
  ms?: number | undefined;
  /** The request, the same in the server and in the page that sent it. */
  request?: string | undefined;
  task?: string | undefined;
}

export function levelAtLeast(level: LogLevel, least: LogLevel): boolean {
  return LOG_LEVELS.indexOf(level) >= LOG_LEVELS.indexOf(least);
}

const pageEntrySchema = z.strictObject({
  at: z.iso.datetime({ offset: true }),
  level: z.enum(LOG_LEVELS),
  area: z.string().min(1).max(60),
  message: z.string().min(1).max(2000),
  data: z.record(z.string(), z.unknown()).optional(),
  ms: z.number().nonnegative().max(86_400_000).optional(),
  request: z.string().max(40).optional(),
});
export type PageLogEntry = z.infer<typeof pageEntrySchema>;

/** POST /api/logs: what one page wrote down since it last sent. */
export const pageLogSchema = z.strictObject({
  /** One page load. */
  page: z.string().min(1).max(40),
  kind: z.enum(['browser', 'window', 'talk']),
  entries: z.array(pageEntrySchema).min(1).max(100),
});
export type PageLog = z.infer<typeof pageLogSchema>;

const list = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((text) => text.split(',').filter(Boolean))
    .pipe(z.array(z.enum(values)));

/** GET /api/logs: newest first. */
export const logQuerySchema = z.strictObject({
  level: z.enum(LOG_LEVELS).default('info'),
  source: list(LOG_SOURCES).optional(),
  /** Words that must all be in the entry, case ignored. */
  q: z.string().max(200).optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  /** Older than this, for the next page. */
  before: z.iso.datetime({ offset: true }).optional(),
  task: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
});
export type LogQuery = z.infer<typeof logQuerySchema>;

export interface LogPage {
  entries: LogEntry[];
  /** There are older ones that match. */
  more: boolean;
}
