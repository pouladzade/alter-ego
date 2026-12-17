import type { LogEntry, LogLevel, LogSource } from '@alter-ego/shared';

export const LEVEL_CHOICES: readonly (readonly [LogLevel, string])[] = [
  ['debug', 'Everything'],
  ['info', 'Normal'],
  ['warn', 'Warnings'],
  ['error', 'Errors'],
];

export const SOURCE_WORDS: Readonly<Record<LogSource, string>> = {
  server: 'Server',
  page: 'Page',
  window: 'Window',
  agent: 'Experts',
  program: 'Programs',
};

export const LEVEL_WORDS: Readonly<Record<LogLevel, string>> = {
  debug: 'detail',
  info: 'info',
  warn: 'warning',
  error: 'error',
};

export const LEVEL_CHIP: Readonly<Record<LogLevel, string>> = {
  debug: 'neutral',
  info: 'info',
  warn: 'warning',
  error: 'danger',
};

/** The same entry, however often it was fetched. */
export function keyOf(entry: LogEntry): string {
  return `${entry.at} ${entry.source} ${entry.request ?? ''} ${entry.message}`;
}

/** New entries in front of the shown ones, newest first, each once. */
export function mergeNewer(shown: readonly LogEntry[], newer: readonly LogEntry[]): LogEntry[] {
  const known = new Set(shown.map(keyOf));
  return [...newer.filter((entry) => !known.has(keyOf(entry))), ...shown];
}

/** Time of the day, with the date when it is not today. */
export function timeOf(at: string, today: Date = new Date()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour12: false });
  return date.toDateString() === today.toDateString()
    ? time
    : `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`;
}

export function duration(ms: number | undefined): string {
  if (ms === undefined) return '';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/** Details of an entry that the line does not show. */
export function detailsOf(entry: LogEntry): Record<string, unknown> | null {
  const details = {
    ...(entry.request ? { request: entry.request } : {}),
    ...(entry.task ? { task: entry.task } : {}),
    ...entry.data,
  };
  return Object.keys(details).length === 0 ? null : details;
}

/** Text to paste for whoever looks into it, oldest first like a log is read. */
export function logReport(entries: readonly LogEntry[]): string {
  return [...entries]
    .reverse()
    .map((e) => {
      const ms = e.ms === undefined ? '' : ` (${duration(e.ms)})`;
      const details = detailsOf(e);
      return `${e.at} ${e.level.toUpperCase()} [${e.source}/${e.area}] ${e.message}${ms}${
        details ? ` ${JSON.stringify(details)}` : ''
      }`;
    })
    .join('\n');
}
