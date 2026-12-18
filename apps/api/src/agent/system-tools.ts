import { z } from 'zod';
import type { AuthorizationContext } from '../authorization/authorization-context';
import type { LookId, LookResult } from '../system/system-look';
import { lookSchema, unitSchema } from '../system/system-look';
import type { ToolSpec } from './assistant-tools';

/** What the chat tool needs from the service that backs it. */
export interface SystemForChat {
  look: (ctx: AuthorizationContext, look: LookId, unit: string | null) => Promise<LookResult>;
  audit: (look: LookId, unit: string | null) => void;
}

const systemLookArgs = z.object({
  look: lookSchema,
  unit: unitSchema.optional(),
});

/**
 * Read-only looks at this computer. The model picks one look by id; it never
 * gets to write a command, and the output is marked as data from the computer.
 */
export function buildSystemTools(ctx: AuthorizationContext, system: SystemForChat): ToolSpec[] {
  return [
    {
      name: 'system_look',
      description:
        'Look at this computer without changing anything. "look" is one of: overview (kernel, uptime, distro), disk, memory, busy (top processes), services (failed units), errors (recent journal errors), unit_log (journal for one unit; put its exact unit name in "unit"), network, updates (apt), boot (slowest boot steps). It returns the plain text, marked as output of this computer.',
      shape: { look: lookSchema, unit: unitSchema.optional() },
      run: async (args) => {
        const { look, unit } = systemLookArgs.parse(args);
        const result = await system.look(ctx, look, unit ?? null);
        system.audit(look, unit ?? null);
        return { computer: true, look, unit: unit ?? null, ...result };
      },
    },
  ];
}
