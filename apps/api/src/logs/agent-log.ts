import type { AgentEvent } from '@alter-ego/shared';
import type { SystemLog } from './system-log';

/** A tool's input is shown this long, enough to see what it was asked to do. */
const INPUT_CHARS = 160;

function shortInput(input: unknown): Record<string, unknown> | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return undefined;
  return Object.fromEntries(
    Object.entries(input as Record<string, unknown>).map(([key, value]) => {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      return [key, text.length <= INPUT_CHARS ? value : `${text.slice(0, INPUT_CHARS)}…`];
    }),
  );
}

/**
 * Writes the work of the experts and of the conversation into the system log, so that it
 * stands in one timeline with the server, the pages and the window. The whole text stays
 * in the activity log; here are what happened, how long tools took, and the errors.
 */
export class AgentLog {
  /** The tool that runs now, per task; the conversation is `chat`. */
  private readonly running = new Map<string, { name: string; at: number }>();

  constructor(private readonly log: SystemLog) {}

  add(event: AgentEvent): void {
    const key = event.taskId ?? 'chat';
    const area = event.taskId === null ? 'chat' : 'task';
    const more = {
      at: event.at,
      ...(event.taskId === null ? {} : { task: event.taskId }),
    };
    const data = event.data ?? {};
    switch (event.type) {
      case 'owner': {
        const via = data['via'] === 'voice' ? ' by voice' : '';
        this.log.write({
          ...more,
          level: 'info',
          source: 'agent',
          area,
          message: `The owner wrote${via} (${event.text.length} characters)`,
        });
        return;
      }
      case 'assistant':
        this.log.write({
          ...more,
          level: 'info',
          source: 'agent',
          area,
          message: `The clone answered (${event.text.length} characters)`,
        });
        return;
      case 'tool': {
        this.running.set(key, { name: event.text, at: Date.parse(event.at) });
        const input = shortInput(event.taskId === null ? data['input'] : data);
        this.log.write({
          ...more,
          level: 'debug',
          source: 'agent',
          area,
          message: `Tool ${event.text}`,
          ...(input ? { data: { input } } : {}),
        });
        return;
      }
      case 'tool_result':
      case 'error': {
        const tool = this.running.get(key);
        this.running.delete(key);
        const ms = tool ? Date.parse(event.at) - tool.at : undefined;
        const failed = event.type === 'error';
        this.log.write({
          ...more,
          level: failed ? 'error' : 'debug',
          source: 'agent',
          area,
          message: failed
            ? tool
              ? `Tool ${tool.name} failed: ${event.text}`
              : event.text
            : `Tool ${tool?.name ?? ''} done`.trim(),
          ...(ms === undefined || Number.isNaN(ms) ? {} : { ms }),
        });
        return;
      }
      default:
        this.log.write({
          ...more,
          level: 'info',
          source: 'agent',
          area,
          message: event.text,
          ...(typeof data['costUsd'] === 'number' ? { data: { costUsd: data['costUsd'] } } : {}),
        });
    }
  }
}
