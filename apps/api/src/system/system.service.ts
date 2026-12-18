import { Inject, Injectable } from '@nestjs/common';
import { AuditRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { validation } from '../errors';
import type { LookId, LookResult } from './system-look';
import { createSystemLook, defaultSystemFs, defaultSystemRunner, unitSchema } from './system-look';

/**
 * Runs the read-only looks at this computer for the owner chat, and writes one
 * audit row per use with only the look id and the unit — never the output.
 */
@Injectable()
export class SystemService {
  private readonly run = createSystemLook({
    runner: defaultSystemRunner(),
    readFile: defaultSystemFs(),
  });

  constructor(@Inject(AuditRepository) private readonly auditRepo: AuditRepository) {}

  async look(ctx: AuthorizationContext, look: LookId, unit: string | null): Promise<LookResult> {
    requireOwner(ctx);
    if (look === 'unit_log' && !unitSchema.safeParse(unit).success) {
      throw validation('unit_log needs a unit name: letters, digits, @ . _ and - only');
    }
    return this.run(look, unit);
  }

  audit(look: LookId, unit: string | null): void {
    this.auditRepo.record({
      actor: 'assistant',
      action: 'system.look',
      decision: 'allow',
      targetType: 'system_look',
      targetId: look,
      reason: unit,
    });
  }
}
