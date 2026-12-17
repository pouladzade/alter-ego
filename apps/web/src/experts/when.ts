import type { ScheduleWhen, Weekday } from '@alter-ego/shared';
import { WEEKDAYS } from '@alter-ego/shared';

/** The form behind "When": every kind keeps its values while the owner looks at another one. */
export interface WhenDraft {
  kind: ScheduleWhen['kind'];
  days: Weekday[];
  time: string;
  every: string;
  date: string;
}

export const DAY_SHORT: Record<Weekday, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

const two = (n: number): string => String(n).padStart(2, '0');

function dateText(day: Date): string {
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

export function whenDraft(now: Date, when?: ScheduleWhen): WhenDraft {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const start: WhenDraft = {
    kind: 'weekly',
    days: WEEKDAYS.slice(0, 5),
    time: '09:00',
    every: '3',
    date: dateText(tomorrow),
  };
  if (!when) return start;
  switch (when.kind) {
    case 'weekly':
      return { ...start, kind: 'weekly', days: when.days, time: when.time };
    case 'hours':
      return { ...start, kind: 'hours', every: String(when.every) };
    case 'once':
      return { ...start, kind: 'once', date: when.date, time: when.time };
  }
}

/** What to send, or what is still missing. */
export function toWhen(draft: WhenDraft): { when: ScheduleWhen } | { problem: string } {
  if (draft.kind === 'hours') {
    const every = Number(draft.every);
    return Number.isInteger(every) && every >= 1 && every <= 168
      ? { when: { kind: 'hours', every } }
      : { problem: 'Hours must be a whole number from 1 to 168.' };
  }
  if (!/^\d{2}:\d{2}$/.test(draft.time)) return { problem: 'Choose a time.' };
  if (draft.kind === 'once') {
    return /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
      ? { when: { kind: 'once', date: draft.date, time: draft.time } }
      : { problem: 'Choose a day.' };
  }
  const days = WEEKDAYS.filter((day) => draft.days.includes(day));
  return days.length > 0
    ? { when: { kind: 'weekly', days, time: draft.time } }
    : { problem: 'Choose at least one day.' };
}

/** "today, 18:00", "tomorrow, 09:00", "Mon 21 Dec, 09:00". */
export function nextText(iso: string, now: Date): string {
  const at = new Date(iso);
  const days = Math.round(
    (new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86_400_000,
  );
  const day =
    days === 0
      ? 'today'
      : days === 1
        ? 'tomorrow'
        : at
            .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
            .replace(',', '');
  return `${day}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}
