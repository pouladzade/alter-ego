import { z } from 'zod';
import type { ScheduleView } from '@alter-ego/shared';
import { changeScheduleInputSchema, createScheduleInputSchema } from '@alter-ego/shared';
import type { AuthorizationContext } from '../authorization/authorization-context';
import type { SchedulesService } from '../schedules/schedules.service';
import type { ToolSpec } from './assistant-tools';

/** The services the schedule tools call: the same ones the Schedule page uses. */
export type SchedulesForChat = Pick<SchedulesService, 'list' | 'create' | 'change' | 'remove'>;

const local = (iso: string | null): string | null =>
  iso === null
    ? null
    : new Date(iso).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' });

function described(s: ScheduleView): Record<string, unknown> {
  return {
    id: s.id,
    expert: s.expert,
    task: s.task,
    title: s.taskTitle,
    input: s.input,
    when: s.sentence,
    on: s.on,
    next: local(s.nextAt),
    last: local(s.lastAt),
    lastResult: s.lastNote ?? s.lastTask?.status,
    cannotStartNow: s.blocked,
  };
}

const { when } = createScheduleInputSchema.shape;
const WHEN =
  'when is {kind:"weekly", days:["mon",…], time:"09:00"} (all seven days for daily), {kind:"hours", every:3}, or {kind:"once", date:"2026-12-31", time:"18:00"}, always in the local time of the owner.';

/** Tools for what the owner wants done regularly, or later. */
export function buildScheduleTools(
  ctx: AuthorizationContext,
  schedules: SchedulesForChat,
): ToolSpec[] {
  const id = z.string();
  return [
    {
      name: 'list_schedules',
      description:
        'What happens by itself at set times, with the next time, how the last time went, and the time it is now.',
      shape: {},
      run: () => ({
        now: local(new Date().toISOString()),
        schedules: schedules.list(ctx).map(described),
      }),
    },
    {
      name: 'add_schedule',
      writes: true,
      description: `Have a task of an expert done regularly or at a later time. Take expert, task and the fields of input from list_experts. ${WHEN} Leave fixed dates out of the input of something that repeats. If the owner names no time, choose a sensible one and say which. It starts by itself; do not call start_runner for it.`,
      shape: createScheduleInputSchema.shape,
      run: (args) => described(schedules.create(ctx, createScheduleInputSchema.parse(args))),
    },
    {
      name: 'change_schedule',
      writes: true,
      description: `Change when or with what something happens, or switch it off and on. Give only what changes; input is the full new form. ${WHEN}`,
      shape: {
        id,
        when: when.optional(),
        input: z.record(z.string(), z.unknown()).optional(),
        on: z.boolean().optional(),
      },
      run: ({ id: which, ...change }) =>
        described(schedules.change(ctx, String(which), changeScheduleInputSchema.parse(change))),
    },
    {
      name: 'remove_schedule',
      writes: true,
      description: 'Delete something that happens by itself, when the owner no longer wants it.',
      shape: { id },
      run: (args) => ({ schedules: schedules.remove(ctx, String(args['id'])).map(described) }),
    },
  ];
}
