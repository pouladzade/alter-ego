import { Inject, Injectable } from '@nestjs/common';
import { modelChoiceSchema } from '@alter-ego/shared';
import type { AgentTask, ModelChoice, ModelsView } from '@alter-ego/shared';
import { AppMetaRepository, AuditRepository } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { validation } from '../errors';
import { ExpertRegistry } from '../experts/expert-registry';
import { taskOf } from '../experts/task-map';
import { ACCOUNT_READER, hasApiKey, standardModel } from './claude-code';
import type { AccountReader } from './claude-code';

const KEY = 'models';
const NOTHING: ModelChoice = { chat: null, experts: null, each: {} };

/** Which model the chat and each expert use. The login is the one of Claude Code. */
@Injectable()
export class ModelsService {
  constructor(
    @Inject(AppMetaRepository) private readonly meta: Pick<AppMetaRepository, 'get' | 'set'>,
    @Inject(AuditRepository) private readonly audit: Pick<AuditRepository, 'record'>,
    @Inject(ExpertRegistry) private readonly experts: Pick<ExpertRegistry, 'get'>,
    @Inject(ACCOUNT_READER) private readonly account: AccountReader,
  ) {}

  forChat(): string {
    return this.chosen().chat ?? standardModel();
  }

  forTask(task: Pick<AgentTask, 'kind' | 'payload'>): string {
    const { experts, each } = this.chosen();
    const own = new Map(Object.entries(each)).get(taskOf(task.kind, task.payload).expert);
    return own ?? experts ?? standardModel();
  }

  async view(ctx: AuthorizationContext): Promise<ModelsView> {
    requireOwner(ctx);
    const account = await this.account();
    return {
      ...account,
      keyIgnored: hasApiKey(),
      standard: standardModel(),
      chosen: this.chosen(),
    };
  }

  /** Holds from the next message and the next task on. */
  async choose(ctx: AuthorizationContext, next: ModelChoice): Promise<ModelsView> {
    requireOwner(ctx);
    const before = this.chosen();
    const view = await this.view(ctx);
    // What is chosen already may stay, also when Claude Code no longer offers it.
    const known = new Set([
      ...view.models.map((m) => m.id),
      ...[before.chat, before.experts, ...Object.values(before.each)],
    ]);
    for (const id of [next.chat, next.experts, ...Object.values(next.each)]) {
      if (id !== null && !known.has(id)) throw validation(`Claude Code does not offer "${id}"`);
    }
    const each = Object.fromEntries(
      Object.entries(next.each).filter(([expert]) => this.experts.get(expert) !== null),
    );
    const chosen: ModelChoice = { chat: next.chat, experts: next.experts, each };
    this.meta.set(KEY, JSON.stringify(chosen));
    this.audit.record({
      actor: 'owner',
      action: 'models.chosen',
      decision: 'allow',
      targetType: 'models',
      targetId: null,
      reason: JSON.stringify(chosen),
    });
    return { ...view, chosen };
  }

  private chosen(): ModelChoice {
    const saved = this.meta.get(KEY);
    if (saved === null) return NOTHING;
    try {
      return modelChoiceSchema.parse(JSON.parse(saved));
    } catch {
      return NOTHING;
    }
  }
}
