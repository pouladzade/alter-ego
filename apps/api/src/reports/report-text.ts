import type { AgentTask } from '@alter-ego/shared';

const MAX_LINE = 300;

/** A finished task, and whether it ran because a schedule said so. */
export interface Finished {
  task: AgentTask;
  planned: boolean;
}

const FIXED: Readonly<Record<string, string>> = {
  linkedin_search: 'Search jobs',
  linkedin_apply: 'Apply to a job',
  gmail_read: 'Read email',
  gmail_send: 'Send an email',
};

export function titleOf(task: AgentTask): string {
  const { title, company } = task.payload;
  if (task.kind === 'linkedin_apply' && typeof title === 'string' && title !== '') {
    return `Apply: ${title}${typeof company === 'string' && company !== '' ? `, ${company}` : ''}`;
  }
  return task.about?.title ?? FIXED[task.kind] ?? task.kind;
}

/** How one task ended, in a sentence. */
export function outcome(task: AgentTask): string {
  if (task.status === 'failed') {
    return `It did not work: ${sentence(task.error ?? 'no reason given')}`;
  }
  const summary = task.result?.['summary'];
  return typeof summary === 'string' && summary.trim() !== '' ? summary.trim() : 'Done.';
}

export function sentence(text: string): string {
  const upper = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(upper) ? upper : `${upper}.`;
}

/** One line of a list: no line breaks, and not longer than someone reads at a glance. */
function short(text: string): string {
  const line = text.replace(/\s+/g, ' ');
  return line.length <= MAX_LINE ? line : `${line.slice(0, MAX_LINE - 1)}…`;
}

/** What the owner reads in the conversation when work has ended. */
export function reportText(finished: readonly Finished[], held: readonly AgentTask[]): string {
  const worked = finished.filter(({ task }) => task.status === 'succeeded').length;
  const [only] = finished;
  const parts: string[] = [];
  if (finished.length === 1 && only) {
    const how = only.planned ? ', as planned' : only.task.status === 'succeeded' ? ' is done' : '';
    parts.push(`**${titleOf(only.task)}**${how}. ${outcome(only.task)}`);
  } else {
    const failed = finished.length - worked;
    parts.push(
      failed === 0
        ? `**All ${worked} tasks are done.**`
        : `**${worked} of ${finished.length} tasks worked, ${failed} did not.**`,
      finished
        .map(
          ({ task }) =>
            `- ${task.status === 'succeeded' ? '✓' : '✗'} ${titleOf(task)}: ${short(outcome(task))}`,
        )
        .join('\n'),
    );
  }
  const [first] = held;
  if (first) {
    const why = first.held?.sentence ?? '';
    parts.push(
      `${held.length === 1 ? 'One more waits' : `${held.length} more wait`}. ${why}`.trim(),
    );
  }
  return parts.join('\n\n');
}

/** For the desktop: no names and no content, because a screen can be seen by others. */
export function noteText(finished: readonly Finished[]): string {
  const failed = finished.filter(({ task }) => task.status === 'failed').length;
  const worked = finished.length - failed;
  return [
    ...(worked > 0 ? [`${worked} done`] : []),
    ...(failed > 0 ? [`${failed} did not work`] : []),
  ].join(', ');
}
