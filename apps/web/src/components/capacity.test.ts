import { describe, expect, it } from 'vitest';
import { capacityStatus } from './capacity';

const settings = {
  dailyCap: 20,
  pacingSeconds: 60,
  breakAfter: 3,
  breakMinutes: 10,
} as const;

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 16, 9, 0, 0);

describe('capacityStatus', () => {
  it('is ready with nothing sent', () => {
    expect(capacityStatus(settings, [], T0)).toEqual({
      usedToday: 0,
      capReached: false,
      nextInSeconds: 0,
      onBreak: false,
      breakRemainingSeconds: 0,
    });
  });

  it('reports the pacing countdown right after a submission', () => {
    const status = capacityStatus(settings, [T0], T0 + 20 * 1000);
    expect(status.usedToday).toBe(1);
    expect(status.nextInSeconds).toBe(40);
    expect(status.onBreak).toBe(false);
  });

  it('reports the daily cap reached', () => {
    const times = Array.from({ length: 20 }, (_, i) => T0 - i * MIN);
    const status = capacityStatus(settings, times, T0 + MIN);
    expect(status.capReached).toBe(true);
  });

  it('reports an active break after a run of submissions', () => {
    // Three submissions, 60s apart, break length 10 minutes.
    const times = [T0, T0 - MIN, T0 - 2 * MIN];
    const status = capacityStatus(settings, times, T0 + 2 * MIN);
    expect(status.onBreak).toBe(true);
    expect(status.breakRemainingSeconds).toBe(8 * 60);
  });

  it('does not report a break when the run has a long gap', () => {
    const times = [T0, T0 - MIN, T0 - 12 * MIN];
    const status = capacityStatus(settings, times, T0 + 2 * MIN);
    expect(status.onBreak).toBe(false);
  });
});
