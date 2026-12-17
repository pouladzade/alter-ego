import type { AgentTask, ExpertTaskItem, ExpertTaskView } from '@alter-ego/shared';

/** The task of the expert an item belongs to. */
export function taskOfItem(
  tasks: readonly ExpertTaskView[],
  item: ExpertTaskItem,
): ExpertTaskView | null {
  return tasks.find((t) => t.id === item.task) ?? null;
}

export const STATUS: Record<AgentTask['status'], { label: string; tone: string }> = {
  queued: { label: 'Queued', tone: 'queued' },
  running: { label: 'Running', tone: 'running' },
  succeeded: { label: 'Done', tone: 'succeeded' },
  failed: { label: 'Failed', tone: 'failed' },
  cancelled: { label: 'Stopped', tone: 'cancelled' },
};

export const EFFECT_STATE: Record<
  NonNullable<AgentTask['effectState']>,
  { label: string; tone: string }
> = {
  reserved: { label: 'Waiting for the outcome', tone: 'warning' },
  confirmed: { label: 'Confirmed', tone: 'succeeded' },
  unknown: { label: 'Unclear: check it', tone: 'warning' },
  failed: { label: 'Nothing was sent', tone: 'neutral' },
};

export function whenText(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
