import { createHash } from 'node:crypto';
import type { QuietHours } from '@alter-ego/shared';

/*
 * Pure file of the news module. Nothing here reads the database or the clock;
 * given the same in keeps the same answers, so the tests can be exact.
 */

/** Drop the query string, keep the path and the hash, drop a trailing slash. */
export function normalizeAddress(address: string): string {
  const url = new URL(address);
  url.search = '';
  let href = url.href;
  if (href.endsWith('/')) {
    // The root path of a bare host is kept; any other trailing slash is dropped.
    if (href.slice(url.origin.length) !== '/') {
      href = href.slice(0, -1);
    }
  }
  return href;
}

/**
 * SHA-256 hex of the normalized address: the key of one item. When a value that
 * changes with new content (the time of the latest message) is given, it is mixed
 * in, so a new reply in a thread already seen counts as news again.
 */
export function keyOfAddress(address: string, changes?: string): string {
  const text = changes === undefined ? address : `${address}\n${changes}`;
  return createHash('sha256').update(text).digest('hex');
}

function minutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

function atTime(on: Date, time: string, addDays: number): Date {
  const [hour, minute] = time.split(':').map(Number);
  const end = new Date(on);
  end.setHours(hour ?? 0, minute ?? 0, 0, 0);
  end.setDate(end.getDate() + addDays);
  return end;
}

/**
 * The time when an item found at `at` may be shown: `at` itself, or the end of
 * the quiet hours it was found inside. `null` means no quiet hours. The times
 * are read as local time, as everywhere in the app.
 */
export function endOfQuietHours(at: Date, hours: QuietHours | null): Date {
  if (hours === null) {
    return at;
  }
  const from = minutes(hours.from);
  const to = minutes(hours.to);
  const now = at.getHours() * 60 + at.getMinutes();

  if (from <= to) {
    return now >= from && now < to ? atTime(at, hours.to, 0) : at;
  }

  // Spans midnight: the evening part ends tomorrow, the early morning part today.
  if (now < to) {
    return atTime(at, hours.to, 0);
  }
  if (now >= from) {
    return atTime(at, hours.to, 1);
  }
  return at;
}

/** `show_from`: the end of the quiet hours when found inside, otherwise the found time. */
export function showFrom(at: Date, hours: QuietHours | null): Date {
  const end = endOfQuietHours(at, hours);
  return end.getTime() <= at.getTime() ? at : end;
}

function bare(host: string): string {
  return host.replace(/^www\./, '');
}

/** Whether an address lies on one of the expert's own sites. */
export function isOnSites(address: string, sites: readonly string[]): boolean {
  let host: string;
  try {
    host = new URL(address).hostname;
  } catch {
    return false;
  }
  const wanted = bare(host);
  return sites.some((site) => bare(site) === wanted);
}
