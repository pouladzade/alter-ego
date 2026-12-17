import { describe, expect, it } from 'vitest';
import type { LogEntry } from '@alter-ego/shared';
import { detailsOf, duration, logReport, mergeNewer, timeOf } from './logText';

const entry = (at: string, message: string, more: Partial<LogEntry> = {}): LogEntry => ({
  at,
  level: 'info',
  source: 'server',
  area: 'app',
  message,
  ...more,
});

describe('the Log screen', () => {
  it('puts new entries in front, each once', () => {
    const a = entry('2026-12-17T10:00:00Z', 'a');
    const b = entry('2026-12-17T10:00:01Z', 'b');
    expect(mergeNewer([a], [b, a]).map((e) => e.message)).toEqual(['b', 'a']);
  });

  it('shows short times and durations', () => {
    expect(duration(undefined)).toBe('');
    expect(duration(420)).toBe('420 ms');
    expect(duration(2500)).toBe('2.5 s');
    expect(duration(42_000)).toBe('42 s');
    const today = new Date('2026-12-17T12:00:00');
    expect(timeOf(new Date('2026-12-17T09:05:03').toISOString(), today)).toMatch(/09:05:03/);
    expect(timeOf(new Date('2026-12-15T09:05:03').toISOString(), today)).toMatch(/15.*09:05:03/);
  });

  it('copies oldest first, with the details a line does not show', () => {
    const text = logReport([
      entry('2026-12-17T10:00:01Z', 'failed', {
        level: 'error',
        request: 'r1',
        ms: 30,
        data: { status: 500 },
      }),
      entry('2026-12-17T10:00:00Z', 'Started'),
    ]);
    expect(text).toBe(
      '2026-12-17T10:00:00Z INFO [server/app] Started\n' +
        '2026-12-17T10:00:01Z ERROR [server/app] failed (30 ms) {"request":"r1","status":500}',
    );
    expect(detailsOf(entry('x', 'y'))).toBeNull();
  });
});
