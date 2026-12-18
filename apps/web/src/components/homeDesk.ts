import type { AgentTask, Approval } from '@alter-ego/shared';
import { askingTasks } from './taskAttention';
import { clockTime } from './cortexState';
import { firstErrorLine, taskKindName, taskTitle } from './taskDetail';

/** One thing on Home that waits for the owner, said in a sentence. */
export interface NeedItem {
  key: string;
  title: string;
  detail: string;
  /** What the button says. */
  action: string;
}

/** One finished task of today, newest first. */
export interface DoneItem {
  key: string;
  time: string;
  text: string;
  failed: boolean;
}

function named(task: AgentTask): string {
  const who = task.about?.expertName ?? taskKindName(task);
  const what = taskTitle(task);
  return what === '' ? who : `${who}: ${what}`;
}

/**
 * What waits for the owner: results nobody knows went out, tasks a rule holds
 * until an OK, then approvals. The same things the count beside "Needs you" counts.
 */
export function needItems(
  tasks: readonly AgentTask[] | null,
  approvals: readonly Approval[] | null,
): NeedItem[] {
  const unclear = (tasks ?? [])
    .filter((t) => t.effectState === 'unknown')
    .map((t) => ({
      key: `unclear-${t.id}`,
      title: named(t),
      detail: 'Nobody knows if it went out. Check the account and tell your clone.',
      action: 'Check it',
    }));
  const asking = askingTasks(tasks).map((t) => ({
    key: `ask-${t.id}`,
    title: named(t),
    detail: t.held?.sentence ?? 'A rule asks you first.',
    action: 'Decide',
  }));
  const pending = (approvals ?? [])
    .filter((a) => a.decision === 'pending' && a.revokedAt === null)
    .map((a) => ({
      key: `approval-${a.id}`,
      title: `Send to ${a.snapshot.recipient}`,
      detail: `Waits for your OK: ${a.snapshot.target}`,
      action: 'Decide',
    }));
  return [...unclear, ...asking, ...pending];
}

function sameDay(iso: string, now: number): boolean {
  const a = new Date(iso);
  const b = new Date(now);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Tasks that ended today, newest first, each in one line. */
export function doneToday(tasks: readonly AgentTask[] | null, now: number, max = 6): DoneItem[] {
  return (tasks ?? [])
    .filter(
      (t): t is AgentTask & { finishedAt: string } =>
        t.finishedAt !== null && t.status !== 'cancelled' && sameDay(t.finishedAt, now),
    )
    .sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt))
    .slice(0, max)
    .map((t) => {
      const failed = t.status === 'failed';
      const reason = firstErrorLine(t.error);
      return {
        key: t.id,
        time: clockTime(t.finishedAt),
        text: failed && reason !== '' ? `${named(t)}. Stopped: ${reason}` : named(t),
        failed,
      };
    });
}
