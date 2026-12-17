import type { ScheduleWhen, Weekday } from '@alter-ego/shared';
import { WEEKDAYS } from '@alter-ego/shared';

const HOUR_MS = 3_600_000;

const DAY_NAME: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/** `Date` counts from Sunday, the week here from Monday. */
function weekdayOf(date: Date): Weekday {
  return WEEKDAYS[(date.getDay() + 6) % 7] as Weekday;
}

function clockOf(time: string): [number, number] {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return [hours, minutes];
}

/**
 * The first time after `after`, or null when there is none any more. Times are
 * local, so nine stays nine when summer time begins or ends. `from` is where
 * "every N hours" counts from.
 */
export function nextTime(when: ScheduleWhen, after: Date, from: Date): Date | null {
  switch (when.kind) {
    case 'hours': {
      const step = when.every * HOUR_MS;
      const passed = Math.max(0, Math.floor((after.getTime() - from.getTime()) / step));
      return new Date(from.getTime() + (passed + 1) * step);
    }
    case 'once': {
      const [year = 0, month = 1, day = 1] = when.date.split('-').map(Number);
      const at = new Date(year, month - 1, day, ...clockOf(when.time));
      return at > after ? at : null;
    }
    case 'weekly':
      for (let ahead = 0; ahead <= 7; ahead += 1) {
        const at = new Date(
          after.getFullYear(),
          after.getMonth(),
          after.getDate() + ahead,
          ...clockOf(when.time),
        );
        if (at > after && when.days.includes(weekdayOf(at))) {
          return at;
        }
      }
      return null;
  }
}

/**
 * The computer was off at the planned time. One late start makes up for it, but
 * not right before the next one.
 */
export function tooLate(planned: Date, next: Date | null, now: Date): boolean {
  return (
    next !== null &&
    now.getTime() - planned.getTime() > HOUR_MS &&
    next.getTime() - now.getTime() < HOUR_MS
  );
}

function daysInWords(days: readonly Weekday[]): string {
  const chosen = WEEKDAYS.filter((day) => days.includes(day));
  const key = chosen.join();
  if (chosen.length === 7) return 'day';
  if (key === 'mon,tue,wed,thu,fri') return 'weekday';
  const names = chosen.map((day) => DAY_NAME[day]);
  const last = names.pop() ?? '';
  return names.length === 0 ? last : `${names.join(', ')} and ${last}`;
}

/** "Every weekday at 09:00". */
export function whenInWords(when: ScheduleWhen): string {
  switch (when.kind) {
    case 'hours':
      return when.every === 1 ? 'Every hour' : `Every ${when.every} hours`;
    case 'weekly':
      return `Every ${daysInWords(when.days)} at ${when.time}`;
    case 'once': {
      const day = new Date(`${when.date}T12:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      return `Once, on ${day} at ${when.time}`;
    }
  }
}
