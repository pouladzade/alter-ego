import { z } from 'zod';
import type { AuthorizationContext } from '../authorization/authorization-context';
import type { AgentService } from './agent.service';
import type { ToolSpec } from './assistant-tools';

/** How often the clone may go on by itself before the owner has to say something. */
export const MAX_STEPS = 5;

/** Writes down what comes after the tasks. */
export type AddFollowUp = (taskIds: string[], what: string) => void;

export function followUpTool(
  ctx: AuthorizationContext,
  agent: Pick<AgentService, 'find'>,
  add: AddFollowUp,
): ToolSpec {
  return {
    name: 'when_done',
    writes: true,
    description:
      'What you still have to do when tasks are finished, such as applying to the jobs a search finds. Your turn ends with your answer, and only with this you get another turn when the tasks are done. Give the ids from start_task or add_task, and in what the complete next step with every number and wish of the owner, because that is all you will have. Use it only for what the owner asked for.',
    shape: {
      task_ids: z.array(z.string()).min(1).max(50),
      what: z.string().min(1).max(2000),
    },
    run: (args) => {
      const ids = [...new Set(args['task_ids'] as string[])];
      const open = ids.filter((id) => {
        const status = agent.find(ctx, id)?.status;
        return status === 'queued' || status === 'running';
      });
      if (open.length === 0) {
        throw new Error('none of these tasks is waiting or running; read list_tasks and go on now');
      }
      add(ids, String(args['what']));
      return { ok: true, waitsFor: open.length };
    },
  };
}
