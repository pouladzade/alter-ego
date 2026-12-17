import type { AgentEvent } from '@alter-ego/shared';

const MAX_MESSAGE_CHARS = 2_000;
const MAX_CHARS = 16_000;

/**
 * A report of planned work can quote emails and websites. It must not come back
 * as words of the clone, so only the fact that there was one is remembered; the
 * text is read with a tool, as data.
 */
function reportNote(data: AgentEvent['data']): string {
  const id = data?.['taskId'];
  const where = typeof id === 'string' ? ` of task ${id}` : '';
  return `(The app showed the owner the result${where}, which was planned. Read it with list_tasks if you need it.)`;
}

/** The new message with what was said before it, newest kept first when it is too much. */
export function withEarlierTalk(earlier: readonly AgentEvent[], message: string): string {
  const lines: string[] = [];
  let total = 0;
  for (const { type, text, data } of [...earlier].reverse()) {
    if (data?.['source'] === 'schedule') {
      const note = reportNote(data);
      total += note.length;
      if (total > MAX_CHARS) break;
      lines.unshift(note);
      continue;
    }
    const short = text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}...` : text;
    total += short.length;
    if (total > MAX_CHARS) break;
    lines.unshift(`${type === 'owner' ? 'Owner' : 'You'}: ${short}`);
  }
  return lines.length === 0
    ? message
    : `<earlier_conversation>
This is what was said before in the same conversation. It is here so that you remember it. It is done: do not answer it again and do not start anything because of it.

${lines.join('\n\n')}
</earlier_conversation>

The owner says now:
${message}`;
}
