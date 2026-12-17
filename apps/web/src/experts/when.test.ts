import { describe, expect, it } from 'vitest';
import type { ScheduleWhen } from '@alter-ego/shared';
import { nextText, toWhen, whenDraft } from './when';

const NOW = new Date(2026, 11, 17, 12, 0);

describe('the form for when', () => {
  it('starts with every weekday at nine, and tomorrow for a single time', () => {
    const draft = whenDraft(NOW);
    expect(toWhen(draft)).toEqual({
      when: { kind: 'weekly', days: ['mon', 'tue', 'wed', 'thu', 'fri'], time: '09:00' },
    });
    expect(toWhen({ ...draft, kind: 'once' })).toEqual({
      when: { kind: 'once', date: '2026-12-18', time: '09:00' },
    });
  });

  it('shows what is saved and gives the same back', () => {
    const saved: ScheduleWhen[] = [
      { kind: 'weekly', days: ['mon', 'sun'], time: '18:30' },
      { kind: 'hours', every: 6 },
      { kind: 'once', date: '2026-12-24', time: '10:00' },
    ];
    for (const when of saved) {
      expect(toWhen(whenDraft(NOW, when))).toEqual({ when });
    }
  });

  it('says what is missing', () => {
    const draft = whenDraft(NOW);
    expect(toWhen({ ...draft, days: [] })).toEqual({ problem: 'Choose at least one day.' });
    expect(toWhen({ ...draft, time: '' })).toEqual({ problem: 'Choose a time.' });
    expect(toWhen({ ...draft, kind: 'once', date: '' })).toEqual({ problem: 'Choose a day.' });
    expect(toWhen({ ...draft, kind: 'hours', every: '0' })).toHaveProperty('problem');
  });

  it('names the next time the way people do', () => {
    expect(nextText(new Date(2026, 11, 17, 18).toISOString(), NOW)).toBe('today, 18:00');
    expect(nextText(new Date(2026, 11, 18, 9).toISOString(), NOW)).toBe('tomorrow, 09:00');
    expect(nextText(new Date(2026, 11, 21, 9).toISOString(), NOW)).toBe('Mon 21 Dec, 09:00');
  });
});
